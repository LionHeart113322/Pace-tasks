import { PermissionsAndroid, Platform } from 'react-native';

import type { CheckinTime, TaskType } from '../types/models';
import { addDays, formatTime, isValidDateISO, parseDateISO, toDateISO } from '../utils/date';
import { callAiAssistant } from './aiClient';

const MIN_VOICE_LISTEN_MS = 10_000;
const VOICE_RESTART_DELAY_MS = 120;
const RETRYABLE_SPEECH_ERRORS = new Set(['no-speech', 'aborted', 'network', '']);

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type NativeVoiceResultsEvent = { value?: string[] };
type NativeVoiceErrorEvent = {
  error?: string | { code?: string; message?: string };
};
type NativeVoiceModule = {
  start: (locale: string) => Promise<unknown> | unknown;
  stop: () => Promise<unknown> | unknown;
  cancel: () => Promise<unknown> | unknown;
  destroy: () => Promise<unknown> | unknown;
  removeAllListeners: () => void;
  isAvailable?: () => Promise<boolean> | boolean;
  onSpeechResults?: ((event: NativeVoiceResultsEvent) => void) | null;
  onSpeechPartialResults?: ((event: NativeVoiceResultsEvent) => void) | null;
  onSpeechError?: ((event: NativeVoiceErrorEvent) => void) | null;
  onSpeechEnd?: (() => void) | null;
};

let cachedNativeVoiceModule: NativeVoiceModule | null | undefined;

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

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | undefined {
  const speechGlobal = globalThis as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };

  return speechGlobal.SpeechRecognition ?? speechGlobal.webkitSpeechRecognition;
}

function getNativeVoiceModule(): NativeVoiceModule | undefined {
  if (Platform.OS === 'web') {
    return undefined;
  }

  if (cachedNativeVoiceModule !== undefined) {
    return cachedNativeVoiceModule ?? undefined;
  }

  try {
    const loaded = require('@react-native-voice/voice') as { default?: NativeVoiceModule } | NativeVoiceModule;
    const module = ('default' in loaded ? loaded.default : loaded) as NativeVoiceModule | undefined;
    cachedNativeVoiceModule = module ?? null;
  } catch {
    cachedNativeVoiceModule = null;
  }

  return cachedNativeVoiceModule ?? undefined;
}

function extractTranscriptFromResultEvent(event: unknown): string {
  const maybeEvent = event as {
    results?: ArrayLike<ArrayLike<{ transcript?: string }>>;
  };
  const transcript = maybeEvent.results?.[0]?.[0]?.transcript;
  return typeof transcript === 'string' ? normalizeVoiceText(transcript) : '';
}

function normalizeVoiceErrorCode(rawCode: string): VoiceCaptureErrorCode {
  if (
    rawCode === 'not-allowed' ||
    rawCode === 'service-not-allowed' ||
    rawCode === 'audio-capture' ||
    rawCode === 'no-speech' ||
    rawCode === 'aborted' ||
    rawCode === 'network' ||
    rawCode === 'start-failed' ||
    rawCode === 'unavailable'
  ) {
    return rawCode;
  }
  return 'unknown';
}

function parseNativeVoiceError(event: NativeVoiceErrorEvent): { code: VoiceCaptureErrorCode; rawCode?: string; message?: string } {
  const raw = event.error;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized.includes('permission') || normalized.includes('not allowed') || normalized.includes('not-allowed')) {
      return { code: 'not-allowed', rawCode: raw, message: raw };
    }
    if (normalized.includes('audio-capture') || normalized.includes('microphone')) {
      return { code: 'audio-capture', rawCode: raw, message: raw };
    }
    if (normalized.includes('network')) {
      return { code: 'network', rawCode: raw, message: raw };
    }
    if (normalized.includes('aborted') || normalized.includes('cancel')) {
      return { code: 'aborted', rawCode: raw, message: raw };
    }
    if (normalized.includes('no match') || normalized.includes('no speech')) {
      return { code: 'no-speech', rawCode: raw, message: raw };
    }
    return { code: 'unknown', rawCode: raw, message: raw };
  }

  const rawCode = typeof raw?.code === 'string' ? raw.code.trim().toLowerCase() : '';
  const rawMessage = typeof raw?.message === 'string' ? raw.message.trim() : undefined;

  return {
    code: normalizeVoiceErrorCode(rawCode),
    rawCode: rawCode || undefined,
    message: rawMessage,
  };
}

async function ensureWebMicrophoneAvailable(): Promise<void> {
  if (Platform.OS !== 'web') {
    return;
  }

  const mediaDevices = globalThis.navigator?.mediaDevices;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    throw new VoiceCaptureError('Voice recognition is unavailable on this device.', 'unavailable');
  }

  try {
    const stream = await mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => {
      track.stop();
    });
  } catch (error) {
    const maybeError = error as { name?: string; message?: string };
    const name = typeof maybeError.name === 'string' ? maybeError.name : '';
    const message = typeof maybeError.message === 'string' ? maybeError.message : undefined;

    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new VoiceCaptureError('Microphone permission was denied.', 'not-allowed', name);
    }

    if (name === 'NotFoundError' || name === 'NotReadableError' || name === 'AbortError') {
      throw new VoiceCaptureError('Microphone is unavailable on this device.', 'audio-capture', name);
    }

    throw new VoiceCaptureError('Could not capture your voice command.', 'unknown', message ?? name);
  }
}

async function ensureNativeMicrophonePermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  const hasPermission = await PermissionsAndroid.check(permission);
  if (hasPermission) {
    return;
  }

  const grantResult = await PermissionsAndroid.request(permission);
  if (grantResult !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new VoiceCaptureError('Microphone permission was denied.', 'not-allowed', grantResult);
  }
}

type CaptureVoiceTranscriptOptions = {
  signal?: AbortSignal;
};

function captureWebVoiceTranscript(options?: CaptureVoiceTranscriptOptions): Promise<string> {
  const { signal } = options ?? {};
  const RecognitionCtor = getSpeechRecognitionCtor();
  if (!RecognitionCtor) {
    return Promise.reject(new VoiceCaptureError('Voice recognition is unavailable on this device.', 'unavailable'));
  }
  if (signal?.aborted) {
    return Promise.reject(new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted'));
  }

  return new Promise((resolve, reject) => {
    const recognition = new RecognitionCtor();
    let settled = false;
    let silenceTimedOut = false;
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    let lastRetryableErrorCode: VoiceCaptureErrorCode | undefined;
    let lastRetryableRawCode: string | undefined;
    const listenDeadlineMs = Date.now() + MIN_VOICE_LISTEN_MS;

    const hasReachedListenDeadline = () => Date.now() >= listenDeadlineMs;

    const cleanup = () => {
      if (restartTimer) {
        clearTimeout(restartTimer);
      }
      clearTimeout(silenceTimeout);
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
    };

    const resolveOnce = (value: string) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(value);
    };

    const rejectOnce = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };

    const rejectVoiceError = (message: string, code: VoiceCaptureErrorCode, rawCode?: string) => {
      rejectOnce(new VoiceCaptureError(message, code, rawCode));
    };

    const scheduleRestart = () => {
      if (settled || silenceTimedOut) {
        return;
      }
      if (restartTimer) {
        clearTimeout(restartTimer);
      }
      restartTimer = setTimeout(() => {
        if (settled || silenceTimedOut) {
          return;
        }
        try {
          recognition.start();
        } catch {
          if (hasReachedListenDeadline()) {
            rejectVoiceError(
              'Could not start voice recognition.',
              'start-failed',
              lastRetryableRawCode ?? lastRetryableErrorCode
            );
            return;
          }
          lastRetryableErrorCode = 'start-failed';
          lastRetryableRawCode = 'start-failed';
          scheduleRestart();
        }
      }, VOICE_RESTART_DELAY_MS);
    };

    const silenceTimeout = setTimeout(() => {
      if (settled) {
        return;
      }
      silenceTimedOut = true;
      try {
        recognition.stop();
      } catch {
        rejectVoiceError(
          'No speech was detected.',
          lastRetryableErrorCode ?? 'no-speech',
          lastRetryableRawCode
        );
      }
    }, MIN_VOICE_LISTEN_MS);
    const handleAbort = () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors when aborting.
      }
      rejectVoiceError('Voice capture was cancelled.', 'aborted', 'aborted');
    };
    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = extractTranscriptFromResultEvent(event);
      if (transcript.length > 0) {
        resolveOnce(transcript);
        try {
          recognition.stop();
        } catch {
          // Ignore stop errors after resolution.
        }
      }
    };
    recognition.onerror = (event) => {
      const maybeError = event as { error?: string };
      const rawErrorCode = typeof maybeError.error === 'string' ? maybeError.error.trim() : '';
      const errorCode = normalizeVoiceErrorCode(rawErrorCode);
      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
        rejectVoiceError('Microphone permission was denied.', errorCode, rawErrorCode);
        return;
      }
      if (errorCode === 'audio-capture') {
        if (!silenceTimedOut && !hasReachedListenDeadline()) {
          lastRetryableErrorCode = errorCode;
          lastRetryableRawCode = rawErrorCode || undefined;
          scheduleRestart();
          return;
        }
        rejectVoiceError('Microphone is unavailable on this device.', errorCode, rawErrorCode);
        return;
      }
      if (!silenceTimedOut && !hasReachedListenDeadline()) {
        lastRetryableErrorCode = errorCode;
        lastRetryableRawCode = rawErrorCode || undefined;
        scheduleRestart();
        return;
      }
      if (RETRYABLE_SPEECH_ERRORS.has(rawErrorCode)) {
        rejectVoiceError('No speech was detected.', errorCode, rawErrorCode);
        return;
      }
      rejectVoiceError('Could not capture your voice command.', errorCode, rawErrorCode);
    };
    recognition.onend = () => {
      if (!settled) {
        if (silenceTimedOut) {
          rejectVoiceError(
            'No speech was detected.',
            lastRetryableErrorCode ?? 'no-speech',
            lastRetryableRawCode
          );
          return;
        }
        scheduleRestart();
      }
    };

    try {
      recognition.start();
    } catch {
      lastRetryableErrorCode = 'start-failed';
      lastRetryableRawCode = 'start-failed';
      scheduleRestart();
    }
  });
}

async function captureNativeVoiceTranscript(options?: CaptureVoiceTranscriptOptions): Promise<string> {
  const { signal } = options ?? {};
  const nativeVoice = getNativeVoiceModule();
  if (!nativeVoice) {
    throw new VoiceCaptureError('Voice recognition is unavailable on this device.', 'unavailable');
  }
  if (signal?.aborted) {
    throw new VoiceCaptureError('Voice capture was cancelled.', 'aborted', 'aborted');
  }

  await ensureNativeMicrophonePermission();

  return new Promise((resolve, reject) => {
    let settled = false;
    let silenceTimedOut = false;
    let restartTimer: ReturnType<typeof setTimeout> | undefined;
    let isStarting = false;
    let lastRetryableErrorCode: VoiceCaptureErrorCode | undefined;
    let lastRetryableRawCode: string | undefined;
    const listenDeadlineMs = Date.now() + MIN_VOICE_LISTEN_MS;

    const hasReachedListenDeadline = () => Date.now() >= listenDeadlineMs;

    const clearVoiceHandlers = () => {
      nativeVoice.onSpeechResults = null;
      nativeVoice.onSpeechPartialResults = null;
      nativeVoice.onSpeechError = null;
      nativeVoice.onSpeechEnd = null;
    };

    const shutdownVoice = async () => {
      try {
        await nativeVoice.stop();
      } catch {
        // Ignore shutdown errors.
      }
      try {
        await nativeVoice.cancel();
      } catch {
        // Ignore shutdown errors.
      }
      try {
        await nativeVoice.destroy();
      } catch {
        // Ignore shutdown errors.
      }
      try {
        nativeVoice.removeAllListeners();
      } catch {
        // Ignore listener cleanup errors.
      }
    };

    const cleanup = () => {
      if (restartTimer) {
        clearTimeout(restartTimer);
      }
      clearTimeout(silenceTimeout);
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
      clearVoiceHandlers();
      void shutdownVoice();
    };

    const resolveOnce = (value: string) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(value);
    };

    const rejectOnce = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };

    const rejectVoiceError = (message: string, code: VoiceCaptureErrorCode, rawCode?: string) => {
      rejectOnce(new VoiceCaptureError(message, code, rawCode));
    };

    const startRecognition = async () => {
      if (settled || silenceTimedOut || isStarting) {
        return;
      }
      isStarting = true;
      try {
        await nativeVoice.start('en-US');
      } catch (error) {
        const rawMessage = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
        lastRetryableErrorCode = 'start-failed';
        lastRetryableRawCode = rawMessage;
        if (hasReachedListenDeadline()) {
          rejectVoiceError('Could not start voice recognition.', 'start-failed', rawMessage);
          return;
        }
        scheduleRestart();
      } finally {
        isStarting = false;
      }
    };

    const scheduleRestart = () => {
      if (settled || silenceTimedOut) {
        return;
      }
      if (restartTimer) {
        clearTimeout(restartTimer);
      }
      restartTimer = setTimeout(() => {
        void startRecognition();
      }, VOICE_RESTART_DELAY_MS);
    };

    const silenceTimeout = setTimeout(() => {
      if (settled) {
        return;
      }
      silenceTimedOut = true;
      rejectVoiceError(
        'No speech was detected.',
        lastRetryableErrorCode ?? 'no-speech',
        lastRetryableRawCode
      );
    }, MIN_VOICE_LISTEN_MS);
    const handleAbort = () => {
      rejectVoiceError('Voice capture was cancelled.', 'aborted', 'aborted');
    };
    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    const resolveFromNativeEvent = (event: NativeVoiceResultsEvent) => {
      const candidate = Array.isArray(event.value) ? event.value.find((entry) => typeof entry === 'string' && entry.trim().length > 0) : undefined;
      const transcript = candidate ? normalizeVoiceText(candidate) : '';
      if (transcript.length > 0) {
        resolveOnce(transcript);
      }
    };

    nativeVoice.onSpeechResults = resolveFromNativeEvent;
    nativeVoice.onSpeechPartialResults = resolveFromNativeEvent;
    nativeVoice.onSpeechError = (event) => {
      const { code, rawCode } = parseNativeVoiceError(event);
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        rejectVoiceError('Microphone permission was denied.', code, rawCode);
        return;
      }
      if (code === 'audio-capture') {
        rejectVoiceError('Microphone is unavailable on this device.', code, rawCode);
        return;
      }

      if (!silenceTimedOut && !hasReachedListenDeadline()) {
        lastRetryableErrorCode = code;
        lastRetryableRawCode = rawCode;
        scheduleRestart();
        return;
      }

      if (RETRYABLE_SPEECH_ERRORS.has(code)) {
        rejectVoiceError('No speech was detected.', code, rawCode);
        return;
      }

      rejectVoiceError('Could not capture your voice command.', code, rawCode);
    };
    nativeVoice.onSpeechEnd = () => {
      if (settled) {
        return;
      }
      if (silenceTimedOut || hasReachedListenDeadline()) {
        rejectVoiceError(
          'No speech was detected.',
          lastRetryableErrorCode ?? 'no-speech',
          lastRetryableRawCode
        );
        return;
      }
      scheduleRestart();
    };

    void startRecognition();
  });
}

export function isVoiceCaptureSupported(): boolean {
  return Boolean(getNativeVoiceModule() || getSpeechRecognitionCtor());
}

export function captureVoiceTranscript(options?: CaptureVoiceTranscriptOptions): Promise<string> {
  if (Platform.OS !== 'web' && getNativeVoiceModule()) {
    return captureNativeVoiceTranscript(options);
  }
  return ensureWebMicrophoneAvailable().then(() => captureWebVoiceTranscript(options));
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

function fallbackParseVoiceCommand(input: VoiceTaskInterpretRequest): VoiceTaskInterpretation {
  const transcript = normalizeVoiceText(input.transcript);
  if (!transcript) {
    return fallbackUnknown('I did not catch that. Please try again.');
  }

  const lowered = transcript.toLowerCase();
  const looksLikeAdd = looksLikeAddIntent(lowered);
  const looksLikeRemove = looksLikeRemoveIntent(lowered);

  if (looksLikeRemove && !looksLikeAdd) {
    const query = buildRemoveQueryFromTranscript(transcript);
    if (!query) {
      return fallbackUnknown('Tell me which task to remove.');
    }

    const { best, bestScore, secondScore } = findBestTaskMatch(input.tasks, query);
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
    const query = buildRemoveQueryFromTranscript(transcript);
    if (!query) {
      return fallbackUnknown('Tell me which task to remove.');
    }

    const { best, bestScore, secondScore } = findBestTaskMatch(input.tasks, query);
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
