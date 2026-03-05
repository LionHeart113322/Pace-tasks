import { Platform } from 'react-native';
import { Audio } from 'expo-av';

import type { CheckinTime, TaskType } from '../types/models';
import { addDays, formatTime, isValidDateISO, parseDateISO, toDateISO } from '../utils/date';
import { callAiAssistant, callSpeechToText } from './aiClient';

const RECORDING_DURATION_MS = 10_000;

export type VoiceCaptureErrorCode =
  | 'not-allowed'
  | 'service-not-allowed'
  | 'audio-capture'
  | 'no-speech'
  | 'aborted'
  | 'network'
  | 'start-failed'
  | 'unavailable'
  | 'unknown';

export class VoiceCaptureError extends Error {
  code: VoiceCaptureErrorCode;
  rawCode?: string;

  constructor(message: string, code: VoiceCaptureErrorCode, rawCode?: string) {
    super(message);
    this.name = 'VoiceCaptureError';
    this.code = code;
    this.rawCode = rawCode;
  }
}

export function isVoiceCaptureError(error: unknown): error is VoiceCaptureError {
  return error instanceof VoiceCaptureError;
}

export type VoiceTaskCandidate = {
  id: string;
  title: string;
  taskType: TaskType;
  dateISO?: string;
};

type VoiceTaskIntent = 'add' | 'remove' | 'unknown';

export type VoiceTaskInterpretation = {
  intent: VoiceTaskIntent;
  confidence: number;
  needsConfirmation: boolean;
  confirmationMessage: string;
  taskType?: TaskType;
  title?: string;
  dateISO?: string;
  dueTime?: CheckinTime;
  targetTaskId?: string;
};

type VoiceTaskInterpretRequest = {
  transcript: string;
  todayISO: string;
  tasks: VoiceTaskCandidate[];
};

type CaptureVoiceTranscriptOptions = {
  signal?: AbortSignal;
};

async function recordWebAudio(signal?: AbortSignal): Promise<string> {
  const mediaDevices = globalThis.navigator?.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    throw new VoiceCaptureError('Voice recognition is unavailable on this device.', 'unavailable');
  }

  let stream: MediaStream;
  try {
    stream = await mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const maybeError = error as { name?: string; message?: string };
    const name = typeof maybeError.name === 'string' ? maybeError.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new VoiceCaptureError('Microphone permission was denied.', 'not-allowed', name);
    }
    if (name === 'NotFoundError' || name === 'NotReadableError' || name === 'AbortError') {
      throw new VoiceCaptureError('Microphone is unavailable on this device.', 'audio-capture', name);
    }
    throw new VoiceCaptureError('Could not access microphone.', 'unknown', name);
  }

  if (signal?.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    throw new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted');
  }

  return new Promise<string>((resolve, reject) => {
    const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
    const chunks: Blob[] = [];
    let settled = false;

    const cleanup = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      try { recorder.stop(); } catch { /* ignore */ }
      cleanup();
      reject(new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted'));
    };

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      if (settled) return;
      settled = true;
      cleanup();

      if (chunks.length === 0) {
        reject(new VoiceCaptureError('No audio was recorded.', 'no-speech'));
        return;
      }

      try {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const arrayBuffer = await blob.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < uint8.length; i++) {
          binary += String.fromCharCode(uint8[i]);
        }
        const base64 = btoa(binary);
        resolve(base64);
      } catch (err) {
        reject(new VoiceCaptureError('Failed to process audio recording.', 'unknown'));
      }
    };

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new VoiceCaptureError('Audio recording failed.', 'audio-capture'));
    };

    recorder.start();
    setTimeout(() => {
      if (!settled && recorder.state === 'recording') {
        recorder.stop();
      }
    }, RECORDING_DURATION_MS);
  });
}

async function recordNativeAudio(signal?: AbortSignal): Promise<{ base64: string; encoding: string; sampleRate: number }> {
  const permissionResponse = await Audio.requestPermissionsAsync();
  if (!permissionResponse.granted) {
    throw new VoiceCaptureError('Microphone permission was denied.', 'not-allowed');
  }

  if (signal?.aborted) {
    throw new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted');
  }

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
  });

  const recording = new Audio.Recording();
  try {
    await recording.prepareToRecordAsync({
      android: {
        extension: '.webm',
        outputFormat: 2, // MPEG_4 — expo-av maps this to webm on supported devices
        audioEncoder: 6, // AAC — will be opus in webm container when available
        sampleRate: 48000,
        numberOfChannels: 1,
        bitRate: 64000,
      },
      ios: {
        extension: '.m4a',
        outputFormat: 'aac',
        audioQuality: 96, // Audio.IOSAudioQuality.MEDIUM
        sampleRate: 44100,
        numberOfChannels: 1,
        bitRate: 64000,
      },
      web: {},
    });
    await recording.startAsync();
  } catch (error) {
    throw new VoiceCaptureError('Could not start audio recording.', 'start-failed');
  }

  // Set up abort handler
  let aborted = false;
  const handleAbort = async () => {
    aborted = true;
    try { await recording.stopAndUnloadAsync(); } catch { /* ignore */ }
  };
  if (signal) {
    signal.addEventListener('abort', handleAbort, { once: true });
  }

  // Wait for recording duration
  await new Promise<void>((resolve) => setTimeout(resolve, RECORDING_DURATION_MS));

  if (signal) {
    signal.removeEventListener('abort', handleAbort);
  }

  if (aborted) {
    throw new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted');
  }

  try {
    await recording.stopAndUnloadAsync();
  } catch {
    throw new VoiceCaptureError('Failed to stop audio recording.', 'audio-capture');
  }

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
  });

  const uri = recording.getURI();
  if (!uri) {
    throw new VoiceCaptureError('No audio file was produced.', 'no-speech');
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        // Strip the data URI prefix (e.g. "data:audio/webm;base64,")
        const base64Data = dataUrl.split(',')[1] ?? '';
        resolve(base64Data);
      };
      reader.onerror = () => reject(new Error('Failed to read audio file.'));
      reader.readAsDataURL(blob);
    });

    const isIOS = Platform.OS === 'ios';
    return {
      base64,
      encoding: isIOS ? 'MP3' : 'WEBM_OPUS',
      sampleRate: isIOS ? 44100 : 48000,
    };
  } catch {
    throw new VoiceCaptureError('Failed to read audio recording.', 'unknown');
  }
}

export function isVoiceCaptureSupported(): boolean {
  if (Platform.OS === 'web') {
    return typeof globalThis.MediaRecorder !== 'undefined';
  }
  return true; // expo-av is always available on native
}

export async function captureVoiceTranscript(options?: CaptureVoiceTranscriptOptions): Promise<string> {
  const { signal } = options ?? {};

  let audioBase64: string;
  let encoding = 'WEBM_OPUS';
  let sampleRate = 48000;

  if (Platform.OS === 'web') {
    audioBase64 = await recordWebAudio(signal);
  } else {
    const result = await recordNativeAudio(signal);
    audioBase64 = result.base64;
    encoding = result.encoding;
    sampleRate = result.sampleRate;
  }

  try {
    const transcript = await callSpeechToText(audioBase64, encoding, sampleRate);
    if (!transcript) {
      throw new VoiceCaptureError('No speech was detected.', 'no-speech');
    }
    return transcript;
  } catch (error) {
    if (error instanceof VoiceCaptureError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : 'Speech-to-text failed.';
    if (message.toLowerCase().includes('timed out')) {
      throw new VoiceCaptureError(message, 'network');
    }
    throw new VoiceCaptureError(message, 'unknown');
  }
}

const ADD_ACTION_VERBS_SOURCE = 'add|create|new|make|schedule|plan|set\\s+up|track';
const ADD_ACTION_VERBS_REGEX = new RegExp(`\\b(?:${ADD_ACTION_VERBS_SOURCE})\\b`, 'i');
const ADD_SOFT_PHRASES_REGEX =
  /\b(?:remember\s+to|remind\s+me\s+to|i\s+need\s+to|i\s+have\s+to|need\s+to|have\s+to|don(?:'|’)?t\s+forget\s+to)\b/i;
const ADD_INTENT_PREFIX_REGEX = new RegExp(
  `^(?:(?:can|could)\\s+you\\s+|please\\s+)?(?:${ADD_ACTION_VERBS_SOURCE}|remember\\s+to|remind\\s+me\\s+to|i\\s+need\\s+to|i\\s+have\\s+to|need\\s+to|have\\s+to|don(?:'|’)?t\\s+forget\\s+to)\\b[:\\s-]*`,
  'i'
);
const ADD_TASK_ARTICLE_PREFIX_REGEX = new RegExp(
  `\\b(?:${ADD_ACTION_VERBS_SOURCE})\\s+a\\s+(?:(?:one[\\s-]?time|daily)\\s+)?tasks?\\b`,
  'i'
);
const REMOVE_INTENT_REGEX = /\b(remove|delete)\b/i;
const DAILY_TASK_MARKERS_REGEX = /\b(?:daily|every\s+day|each\s+day|weekdays?|every\s+weekday|each\s+weekday)\b/i;
const ONE_TIME_TASK_MARKERS_REGEX = /\b(?:one[\s-]?time|once|today|tomorrow)\b/i;
const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}\b/;
const EXPLICIT_ISO_DATE_REGEX = /\bon\s+\d{4}-\d{2}-\d{2}\b/i;
const WEEKDAY_CAPTURE_REGEX = /\b(next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
const WEEKDAY_REPLACE_REGEX = /\b(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
const CONTEXTUAL_12H_TIME_REGEX = /\b(?:until|by|at|before)\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/gi;
const CONTEXTUAL_24H_TIME_REGEX = /\b(?:until|by|at|before)\s+([01]?\d|2[0-3]):([0-5]\d)\b/gi;
const ANY_12H_TIME_REGEX = /\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/gi;
const ANY_24H_TIME_REGEX = /\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;
const CONTEXTUAL_TIME_REPLACE_REGEX =
  /\b(?:until|by|at|before)\s+(?:(?:\d{1,2}(?::[0-5]\d)?\s*(?:am|pm))|(?:(?:[01]?\d|2[0-3]):[0-5]\d))\b/gi;
const TIME_REPLACE_REGEX = /\b(?:\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)|(?:[01]?\d|2[0-3]):[0-5]\d)\b/gi;

const WEEKDAY_NAME_TO_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

type TaskTypeInference = {
  taskType: TaskType;
  inferredByDefault: boolean;
};

type VoiceSchedule = {
  dateISO?: string;
  dueTime?: CheckinTime;
  hasExplicitDate: boolean;
};

function normalizeVoiceText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}



function normalizeIntent(value: unknown): VoiceTaskIntent {
  if (value === 'add' || value === 'remove') {
    return value;
  }
  return 'unknown';
}

function normalizeTaskType(value: unknown): TaskType | undefined {
  if (value === 'daily' || value === 'one-time') {
    return value;
  }
  return undefined;
}

function clampConfidence(value: unknown, fallback = 0.5): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, parsed));
}

function truncateText(value: string, maxLength: number): string {
  return normalizeVoiceText(value).slice(0, maxLength);
}

function looksLikeRemoveIntent(transcript: string): boolean {
  return REMOVE_INTENT_REGEX.test(transcript);
}

function looksLikeAddIntent(transcript: string): boolean {
  const hasActionVerb = ADD_ACTION_VERBS_REGEX.test(transcript);
  const hasSoftPhrase = ADD_SOFT_PHRASES_REGEX.test(transcript);
  const hasRemoveIntent = looksLikeRemoveIntent(transcript);
  return hasActionVerb || (hasSoftPhrase && !hasRemoveIntent);
}

function hasAddTaskArticlePrefix(transcript: string): boolean {
  return ADD_TASK_ARTICLE_PREFIX_REGEX.test(normalizeVoiceText(transcript));
}

function sanitizeAddTitle(title: string, transcript: string): string {
  let normalized = normalizeVoiceText(title);
  if (hasAddTaskArticlePrefix(transcript)) {
    normalized = normalized.replace(/^a\s+/i, '');
  }
  normalized = normalized.replace(/^to\s+/i, '').trim();
  return truncateText(normalized, 140);
}

function hasExplicitOneTimeMarker(transcript: string): boolean {
  const normalized = transcript.toLowerCase();
  return (
    ONE_TIME_TASK_MARKERS_REGEX.test(normalized) ||
    EXPLICIT_ISO_DATE_REGEX.test(normalized) ||
    WEEKDAY_CAPTURE_REGEX.test(normalized)
  );
}

function inferTaskTypeFromTranscript(transcript: string): TaskTypeInference {
  const normalized = transcript.toLowerCase();
  if (DAILY_TASK_MARKERS_REGEX.test(normalized)) {
    return {
      taskType: 'daily',
      inferredByDefault: false,
    };
  }

  if (hasExplicitOneTimeMarker(normalized)) {
    return {
      taskType: 'one-time',
      inferredByDefault: false,
    };
  }

  return {
    taskType: 'one-time',
    inferredByDefault: true,
  };
}

function parse12HourTime(
  hourValue: string | undefined,
  minuteValue: string | undefined,
  periodValue: string | undefined
): CheckinTime | undefined {
  const hour = Number(hourValue);
  const minute = minuteValue ? Number(minuteValue) : 0;
  const period = periodValue?.toLowerCase();

  if (!Number.isInteger(hour) || hour < 1 || hour > 12 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return undefined;
  }
  if (period !== 'am' && period !== 'pm') {
    return undefined;
  }

  const hour24 = period === 'pm' ? (hour % 12) + 12 : hour % 12;
  return { hour: hour24, minute };
}

function parse24HourTime(hourValue: string | undefined, minuteValue: string | undefined): CheckinTime | undefined {
  const hour = Number(hourValue);
  const minute = Number(minuteValue);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return undefined;
  }

  return { hour, minute };
}

function parseTimeWithRegex(
  transcript: string,
  expression: RegExp,
  parser: (match: RegExpExecArray) => CheckinTime | undefined
): CheckinTime | undefined {
  expression.lastIndex = 0;
  let match = expression.exec(transcript);
  while (match) {
    const parsed = parser(match);
    if (parsed) {
      return parsed;
    }
    match = expression.exec(transcript);
  }
  return undefined;
}

function parseDueTimeFromTranscript(transcript: string): CheckinTime | undefined {
  return (
    parseTimeWithRegex(transcript, CONTEXTUAL_12H_TIME_REGEX, (match) => parse12HourTime(match[1], match[2], match[3])) ||
    parseTimeWithRegex(transcript, CONTEXTUAL_24H_TIME_REGEX, (match) => parse24HourTime(match[1], match[2])) ||
    parseTimeWithRegex(transcript, ANY_12H_TIME_REGEX, (match) => parse12HourTime(match[1], match[2], match[3])) ||
    parseTimeWithRegex(transcript, ANY_24H_TIME_REGEX, (match) => parse24HourTime(match[1], match[2]))
  );
}

function resolveWeekdayDateISO(weekdayName: string, hasNextPrefix: boolean, todayISO: string): string | undefined {
  const targetWeekday = WEEKDAY_NAME_TO_INDEX[weekdayName];
  if (targetWeekday === undefined) {
    return undefined;
  }

  const today = parseDateISO(todayISO);
  const todayWeekday = today.getDay();
  let deltaDays = (targetWeekday - todayWeekday + 7) % 7;
  if (hasNextPrefix && deltaDays === 0) {
    deltaDays = 7;
  }
  return toDateISO(addDays(today, deltaDays));
}

function parseDateFromTranscript(transcript: string, todayISO: string): string | undefined {
  const normalized = transcript.toLowerCase();
  if (/\btoday\b/.test(normalized)) {
    return todayISO;
  }
  if (/\btomorrow\b/.test(normalized)) {
    return toDateISO(addDays(parseDateISO(todayISO), 1));
  }

  const explicitDateMatch = transcript.match(ISO_DATE_REGEX);
  if (explicitDateMatch && isValidDateISO(explicitDateMatch[0])) {
    return explicitDateMatch[0];
  }

  const weekdayMatch = normalized.match(WEEKDAY_CAPTURE_REGEX);
  if (!weekdayMatch?.[2]) {
    return undefined;
  }

  return resolveWeekdayDateISO(weekdayMatch[2], Boolean(weekdayMatch[1]), todayISO);
}

function parseScheduleFromTranscript(transcript: string, todayISO: string): VoiceSchedule {
  const dueTime = parseDueTimeFromTranscript(transcript);
  const explicitDateISO = parseDateFromTranscript(transcript, todayISO);

  if (explicitDateISO) {
    return {
      dateISO: explicitDateISO,
      dueTime,
      hasExplicitDate: true,
    };
  }

  if (!dueTime) {
    return {
      hasExplicitDate: false,
    };
  }

  const todayDate = parseDateISO(todayISO);
  const dueDateCandidate = new Date(todayDate);
  dueDateCandidate.setHours(dueTime.hour, dueTime.minute, 0, 0);
  const fallbackDateISO = dueDateCandidate.getTime() > Date.now() ? todayISO : toDateISO(addDays(todayDate, 1));

  return {
    dateISO: fallbackDateISO,
    dueTime,
    hasExplicitDate: false,
  };
}

export function normalizeForMatching(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function scoreTaskMatch(taskTitle: string, query: string): number {
  const normalizedTask = normalizeForMatching(taskTitle);
  const normalizedQuery = normalizeForMatching(query);
  if (!normalizedTask || !normalizedQuery) {
    return 0;
  }
  if (normalizedTask === normalizedQuery) {
    return 1;
  }
  if (normalizedTask.startsWith(normalizedQuery) || normalizedQuery.startsWith(normalizedTask)) {
    return 0.95;
  }
  if (normalizedTask.includes(normalizedQuery) || normalizedQuery.includes(normalizedTask)) {
    return 0.88;
  }

  const queryTokens = normalizedQuery.split(' ');
  const taskTokens = new Set(normalizedTask.split(' '));
  const tokenMatches = queryTokens.filter((token) => taskTokens.has(token)).length;
  if (tokenMatches === 0) {
    return 0;
  }

  return Math.min(0.84, tokenMatches / queryTokens.length);
}

function findBestTaskMatch(
  tasks: VoiceTaskCandidate[],
  query: string
): {
  best?: VoiceTaskCandidate;
  bestScore: number;
  secondScore: number;
} {
  let best: VoiceTaskCandidate | undefined;
  let bestScore = 0;
  let secondScore = 0;

  tasks.forEach((task) => {
    const score = scoreTaskMatch(task.title, query);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = task;
      return;
    }
    if (score > secondScore) {
      secondScore = score;
    }
  });

  return { best, bestScore, secondScore };
}

function buildAddTitleFromTranscript(transcript: string): string {
  let title = normalizeVoiceText(transcript);
  title = title.replace(ADD_INTENT_PREFIX_REGEX, '');
  title = title
    .replace(/\b(one[\s-]?time|daily)\b/gi, ' ')
    .replace(/\btasks?\b/gi, ' ')
    .replace(/\b(named|called)\b/gi, ' ')
    .replace(/\b(today|tomorrow)\b/gi, ' ')
    .replace(/\bon\s+\d{4}-\d{2}-\d{2}\b/gi, ' ')
    .replace(WEEKDAY_REPLACE_REGEX, ' ')
    .replace(CONTEXTUAL_TIME_REPLACE_REGEX, ' ')
    .replace(TIME_REPLACE_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return sanitizeAddTitle(title, transcript);
}

function buildAddScheduleLabel(taskType: TaskType, dateISO?: string, dueTime?: CheckinTime): string {
  if (taskType === 'daily') {
    return dueTime ? ` at ${formatTime(dueTime)}` : '';
  }

  if (dateISO && dueTime) {
    return ` on ${dateISO} at ${formatTime(dueTime)}`;
  }
  if (dateISO) {
    return ` on ${dateISO}`;
  }
  if (dueTime) {
    return ` at ${formatTime(dueTime)}`;
  }
  return '';
}

function buildAddConfirmationMessage(payload: {
  taskType: TaskType;
  title: string;
  dateISO?: string;
  dueTime?: CheckinTime;
  needsConfirmation: boolean;
}): string {
  const taskLabel = payload.taskType === 'daily' ? 'daily task' : 'one-time task';
  const scheduleLabel = buildAddScheduleLabel(payload.taskType, payload.dateISO, payload.dueTime);
  if (payload.needsConfirmation) {
    return `I heard: add ${taskLabel} "${payload.title}"${scheduleLabel}. Is that right?`;
  }
  return `Add ${taskLabel} "${payload.title}"${scheduleLabel}.`;
}

function buildRemoveQueryFromTranscript(transcript: string): string {
  const query = transcript
    .replace(/\b(remove|delete)\b/gi, '')
    .replace(/\b(one[\s-]?time|daily)\b/gi, '')
    .replace(/\btasks?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return truncateText(query, 140);
}

function fallbackUnknown(message?: string): VoiceTaskInterpretation {
  return {
    intent: 'unknown',
    confidence: 0,
    needsConfirmation: false,
    confirmationMessage:
      message ??
      'I could not tell if you wanted to add or remove a task. Try "add task read a book", "I need to read until 8 pm", or "remove task morning planning".',
  };
}

function tryMatchRemoveIntent(transcript: string, tasks: VoiceTaskCandidate[]): VoiceTaskInterpretation {
  const query = buildRemoveQueryFromTranscript(transcript);
  if (!query) {
    return fallbackUnknown('Tell me which task to remove.');
  }

  const { best, bestScore, secondScore } = findBestTaskMatch(tasks, query);
  if (!best || bestScore < 0.62) {
    return fallbackUnknown(`I could not find a task matching "${query}".`);
  }

  const ambiguityPenalty = secondScore >= bestScore - 0.08 ? 0.2 : 0;
  const confidence = Math.max(0.45, Math.min(0.99, bestScore - ambiguityPenalty));
  const needsConfirmation = confidence < 0.92;
  const dateSuffix = best.taskType === 'one-time' && best.dateISO ? ` (${best.dateISO})` : '';

  return {
    intent: 'remove',
    confidence,
    needsConfirmation,
    taskType: best.taskType,
    targetTaskId: best.id,
    title: best.title,
    dateISO: best.dateISO,
    confirmationMessage: needsConfirmation
      ? `I heard: remove "${best.title}"${dateSuffix}. Is that right?`
      : `Remove "${best.title}"${dateSuffix}.`,
  };
}

function fallbackParseVoiceCommand(input: VoiceTaskInterpretRequest): VoiceTaskInterpretation {
  const transcript = normalizeVoiceText(input.transcript);
  if (!transcript) {
    return fallbackUnknown('I did not catch that. Please try again.');
  }

  const lowered = transcript.toLowerCase();
  const looksLikeAdd = looksLikeAddIntent(lowered);
  const looksLikeRemove = looksLikeRemoveIntent(lowered);

  if (looksLikeRemove && !looksLikeAdd) {
    return tryMatchRemoveIntent(transcript, input.tasks);
  }

  if (looksLikeAdd) {
    const title = buildAddTitleFromTranscript(transcript);
    if (!title) {
      return fallbackUnknown('Please tell me the task title to add.');
    }

    const taskTypeInference = inferTaskTypeFromTranscript(transcript);
    const taskType = taskTypeInference.taskType;
    const schedule = parseScheduleFromTranscript(transcript, input.todayISO);
    const dateISO = taskType === 'one-time' ? schedule.dateISO ?? input.todayISO : undefined;
    const confidence = taskTypeInference.inferredByDefault ? 0.82 : 0.9;
    const needsConfirmation = confidence < 0.9;

    return {
      intent: 'add',
      confidence,
      needsConfirmation,
      taskType,
      title,
      dateISO,
      dueTime: schedule.dueTime,
      confirmationMessage: buildAddConfirmationMessage({
        taskType,
        title,
        dateISO,
        dueTime: schedule.dueTime,
        needsConfirmation,
      }),
    };
  }

  if (looksLikeRemove) {
    return tryMatchRemoveIntent(transcript, input.tasks);
  }

  return fallbackUnknown();
}

function sanitizeTasks(tasks: VoiceTaskCandidate[]): VoiceTaskCandidate[] {
  return tasks
    .filter(
      (task) =>
        task &&
        typeof task.id === 'string' &&
        task.id.trim().length > 0 &&
        typeof task.title === 'string' &&
        task.title.trim().length > 0 &&
        (task.taskType === 'daily' || task.taskType === 'one-time')
    )
    .slice(0, 120)
    .map((task) => ({
      id: task.id.trim(),
      title: truncateText(task.title, 140),
      taskType: task.taskType,
      dateISO: task.taskType === 'one-time' && task.dateISO && isValidDateISO(task.dateISO) ? task.dateISO : undefined,
    }));
}

function normalizeAiVoiceInterpretation(
  raw: unknown,
  request: VoiceTaskInterpretRequest
): VoiceTaskInterpretation | undefined {
  const payload = (raw && typeof raw === 'object' && 'command' in (raw as Record<string, unknown>)
    ? (raw as { command?: unknown }).command
    : raw) as Record<string, unknown> | undefined;

  if (!payload || typeof payload !== 'object') {
    return undefined;
  }

  const intent = normalizeIntent(payload.intent);
  const confidence = clampConfidence(payload.confidence, 0.55);
  const taskType = normalizeTaskType(payload.taskType);
  const taskTypeInference = inferTaskTypeFromTranscript(request.transcript);
  const transcriptSchedule = parseScheduleFromTranscript(request.transcript, request.todayISO);
  const rawTitle = typeof payload.title === 'string' ? truncateText(payload.title, 140) : undefined;
  const targetTaskId = typeof payload.targetTaskId === 'string' ? payload.targetTaskId.trim() : undefined;
  const dateISO =
    typeof payload.dateISO === 'string' && isValidDateISO(payload.dateISO) ? payload.dateISO : undefined;
  const confirmationMessage =
    typeof payload.confirmationMessage === 'string' && payload.confirmationMessage.trim().length > 0
      ? truncateText(payload.confirmationMessage, 220)
      : '';

  const hasValidTargetId = !!targetTaskId && request.tasks.some((task) => task.id === targetTaskId);
  const needsConfirmationFromPayload =
    typeof payload.needsConfirmation === 'boolean' ? payload.needsConfirmation : confidence < 0.9;

  if (intent === 'add') {
    const title = rawTitle ? sanitizeAddTitle(rawTitle, request.transcript) : buildAddTitleFromTranscript(request.transcript);
    if (!title) {
      return undefined;
    }

    const resolvedTaskType = taskTypeInference.taskType;
    const resolvedDateISO =
      resolvedTaskType === 'one-time'
        ? transcriptSchedule.dateISO ?? dateISO ?? request.todayISO
        : undefined;
    const needsConfirmation =
      needsConfirmationFromPayload || confidence < 0.84 || taskTypeInference.inferredByDefault;
    return {
      intent,
      confidence,
      needsConfirmation,
      confirmationMessage:
        confirmationMessage ||
        buildAddConfirmationMessage({
          taskType: resolvedTaskType,
          title,
          dateISO: resolvedDateISO,
          dueTime: transcriptSchedule.dueTime,
          needsConfirmation,
        }),
      taskType: resolvedTaskType,
      title,
      dateISO: resolvedDateISO,
      dueTime: transcriptSchedule.dueTime,
    };
  }

  if (intent === 'remove') {
    if (!hasValidTargetId && !rawTitle) {
      return undefined;
    }

    return {
      intent,
      confidence,
      needsConfirmation: needsConfirmationFromPayload || confidence < 0.9 || !hasValidTargetId,
      confirmationMessage:
        confirmationMessage ||
        `I heard: remove "${rawTitle ?? 'that task'}". Is that right?`,
      taskType,
      title: rawTitle,
      dateISO,
      targetTaskId: hasValidTargetId ? targetTaskId : undefined,
    };
  }

  const unknownMessage = confirmationMessage || 'I could not confidently interpret that voice command.';
  return fallbackUnknown(unknownMessage);
}

async function callAiVoiceParser(request: VoiceTaskInterpretRequest): Promise<VoiceTaskInterpretation | undefined> {
  try {
    const result = await callAiAssistant('voice-command', {
      transcript: request.transcript,
      todayISO: request.todayISO,
      tasks: sanitizeTasks(request.tasks),
    });
    return normalizeAiVoiceInterpretation(result, request);
  } catch {
    return undefined;
  }
}

export async function interpretVoiceTaskCommand(request: VoiceTaskInterpretRequest): Promise<VoiceTaskInterpretation> {
  const normalizedRequest: VoiceTaskInterpretRequest = {
    transcript: truncateText(request.transcript, 400),
    todayISO: request.todayISO,
    tasks: sanitizeTasks(request.tasks),
  };

  if (!normalizedRequest.transcript) {
    return fallbackUnknown('I did not catch that. Please try again.');
  }

  const aiInterpretation = await callAiVoiceParser(normalizedRequest);
  if (aiInterpretation && aiInterpretation.intent !== 'unknown') {
    return aiInterpretation;
  }

  const fallbackInterpretation = fallbackParseVoiceCommand(normalizedRequest);
  if (fallbackInterpretation.intent !== 'unknown') {
    return fallbackInterpretation;
  }

  return aiInterpretation ?? fallbackInterpretation;
}
