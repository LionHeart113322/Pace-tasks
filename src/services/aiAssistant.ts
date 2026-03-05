import type { TaskType } from '../types/models';
import { isValidDateISO } from '../utils/date';
import { AiRequestError, callAiAssistant } from './aiClient';

type EasyHintRequest = {
  taskTitle: string;
  taskType: TaskType;
  taskDateISO?: string;
};

type ChatHistoryItem = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

type ChatMode = 'task' | 'general' | 'summary';

type ChatReplyRequest = {
  taskTitle: string;
  message: string;
  taskType?: TaskType;
  taskDateISO?: string;
  history?: ChatHistoryItem[];
  mode?: ChatMode;
};

type DaySketchSummaryRequest = {
  dateISO: string;
  completedTaskCount: number;
  totalTaskCount: number;
  dailyTaskCount: number;
  oneTimeTaskCount: number;
  highlight?: string;
  challenge?: string;
};

type WeekSketchSummaryRequest = {
  weekLabel: string;
  completedTaskCount: number;
  daysWithHighlights: number;
  daysWithChallenges: number;
  highlightSnippets: string[];
  challengeSnippets: string[];
};

const MAX_HISTORY_ITEMS = 8;
const MAX_HISTORY_ITEM_LENGTH = 500;
const MAX_TASK_TITLE_LENGTH = 140;
const MAX_MESSAGE_LENGTH = 1_200;
const MAX_REPLY_LENGTH = 1_200;

function cleanText(value: unknown, maxLength = Number.MAX_SAFE_INTEGER): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

function compactPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

function toValidDateISO(value?: string): string | undefined {
  const normalized = cleanText(value, 10);
  if (!normalized) {
    return undefined;
  }
  return isValidDateISO(normalized) ? normalized : undefined;
}

function sanitizeHistory(history: ChatReplyRequest['history']): ChatHistoryItem[] {
  if (!Array.isArray(history)) {
    return [];
  }

  return history
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
    .map((item) => ({
      role: item.role,
      content: cleanText(item.content, MAX_HISTORY_ITEM_LENGTH),
    }))
    .filter((item) => item.content.length > 0)
    .slice(-MAX_HISTORY_ITEMS);
}

function firstSentence(value: string): string {
  const normalized = cleanText(value, MAX_REPLY_LENGTH);
  if (!normalized) {
    return '';
  }
  const match = normalized.match(/^(.+?[.!?])(\s|$)/);
  return match?.[1]?.trim() ?? normalized;
}

function detectMode(message: string, mode: ChatMode): ChatMode {
  if (mode !== 'general') {
    return mode;
  }

  const normalized = message.toLowerCase();
  if (/\b(summary|summarize|recap|review|how am i doing|how did i do)\b/.test(normalized)) {
    return 'summary';
  }

  if (
    /\b(help|stuck|start|first step|next step)\b/.test(normalized) &&
    /\b(task|tasks|todo|to-do)\b/.test(normalized)
  ) {
    return 'task';
  }

  return mode;
}

function isFallbackModel(value: unknown): boolean {
  return cleanText(value, 24).toLowerCase() === 'fallback';
}

function shouldRethrowAiError(error: unknown): boolean {
  return error instanceof AiRequestError;
}

async function requestHint(payload: {
  taskTitle: string;
  taskType?: TaskType;
  taskDateISO?: string;
}): Promise<string | undefined> {
  const response = await callAiAssistant(
    'hint',
    compactPayload({
      taskTitle: payload.taskTitle,
      taskType: payload.taskType,
      taskDateISO: payload.taskDateISO,
    })
  );

  if (isFallbackModel(response.model)) {
    const errorMessage = cleanText(response.error, 320);
    throw new AiRequestError(errorMessage || 'AI service is currently unavailable. Please try again.');
  }

  // Supabase edge function returns "hint"; keep "reply" for backward compatibility.
  const hint = cleanText(response.hint, MAX_REPLY_LENGTH);
  if (hint) {
    return hint;
  }

  const reply = cleanText(response.reply, MAX_REPLY_LENGTH);
  if (reply) {
    return reply;
  }

  throw new AiRequestError('AI response did not include hint text.');
}

async function requestChat(payload: {
  taskTitle: string;
  message: string;
  taskType?: TaskType;
  taskDateISO?: string;
  history?: ChatHistoryItem[];
  mode: ChatMode;
}): Promise<string | undefined> {
  const response = await callAiAssistant(
    'chat',
    compactPayload({
      taskTitle: payload.taskTitle,
      taskType: payload.taskType,
      taskDateISO: payload.taskDateISO,
      message: payload.message,
      history: payload.history,
      mode: payload.mode,
    })
  );

  if (isFallbackModel(response.model)) {
    const errorMessage = cleanText(response.error, 320);
    throw new AiRequestError(errorMessage || 'AI service is currently unavailable. Please try again.');
  }

  const reply = cleanText(response.reply, MAX_REPLY_LENGTH);
  if (reply) {
    return reply;
  }

  throw new AiRequestError('AI response did not include reply text.');
}

function buildHintFallback(taskTitle: string): string {
  const title = cleanText(taskTitle, MAX_TASK_TITLE_LENGTH);
  if (title && title.length <= 48) {
    return `Open "${title}" and do one 30-second setup move now.`;
  }
  return 'Put what you need on the table and do 30 seconds.';
}

function buildChatFallback(taskTitle: string, mode: ChatMode): string {
  if (mode === 'summary') {
    return 'I could not generate a summary right now. Please try again.';
  }
  if (mode === 'general') {
    return 'I could not generate a response right now. Please try again.';
  }
  const title = cleanText(taskTitle, MAX_TASK_TITLE_LENGTH) || 'your task';
  return `Do one 2-minute action for "${title}" now, then report what happened.`;
}

function buildDaySketchFallback(request: DaySketchSummaryRequest): string {
  const wins = cleanText(request.highlight, 220);
  const friction = cleanText(request.challenge, 220);
  return `${request.completedTaskCount}/${request.totalTaskCount} tasks completed. ${
    wins ? `Highlight: ${wins}` : 'No highlight was logged.'
  } ${friction ? `Friction: ${friction}` : 'No challenge was logged.'}`;
}

function buildWeekSketchFallback(request: WeekSketchSummaryRequest): string {
  const win = cleanText(request.highlightSnippets[0], 220);
  const friction = cleanText(request.challengeSnippets[0], 220);
  return `${request.completedTaskCount} tasks completed this week. ${
    win ? `Top win: ${win}` : 'No highlights were logged.'
  } ${friction ? `Main friction: ${friction}` : 'No challenges were logged.'}`;
}

function buildDaySummaryMessage(request: DaySketchSummaryRequest): string {
  const highlight = cleanText(request.highlight, 220) || 'none logged';
  const challenge = cleanText(request.challenge, 220) || 'none logged';
  return [
    'Write a day summary in 2-4 short sentences.',
    `Date: ${cleanText(request.dateISO, 10)}`,
    `Completed: ${request.completedTaskCount}/${request.totalTaskCount} tasks`,
    `Daily tasks: ${request.dailyTaskCount}, one-time tasks: ${request.oneTimeTaskCount}`,
    `Highlight: ${highlight}`,
    `Challenge: ${challenge}`,
    'Mention wins, friction, and one practical focus for next day.',
  ].join('\n');
}

function buildWeekSummaryMessage(request: WeekSketchSummaryRequest): string {
  const highlights = request.highlightSnippets.map((item) => cleanText(item, 140)).filter(Boolean).slice(0, 4);
  const challenges = request.challengeSnippets.map((item) => cleanText(item, 140)).filter(Boolean).slice(0, 4);

  return [
    'Write a weekly summary in 2-4 short sentences.',
    `Week: ${cleanText(request.weekLabel, 80)}`,
    `Completed tasks: ${request.completedTaskCount}`,
    `Days with highlights: ${request.daysWithHighlights}`,
    `Days with challenges: ${request.daysWithChallenges}`,
    `Highlights: ${highlights.length > 0 ? highlights.join(' | ') : 'none logged'}`,
    `Challenges: ${challenges.length > 0 ? challenges.join(' | ') : 'none logged'}`,
    'Mention wins, friction, and one practical focus for next week.',
  ].join('\n');
}

function isProRequiredError(error: unknown): boolean {
  return error instanceof AiRequestError && error.status === 403;
}

export async function fetchEasyStartHint(request: EasyHintRequest): Promise<string> {
  const taskTitle = cleanText(request.taskTitle, MAX_TASK_TITLE_LENGTH);
  if (!taskTitle) {
    return buildHintFallback(request.taskTitle);
  }

  try {
    const reply = await requestHint({
      taskTitle,
      taskType: request.taskType,
      taskDateISO: toValidDateISO(request.taskDateISO),
    });
    if (reply) {
      return firstSentence(reply);
    }
  } catch (error) {
    if (isProRequiredError(error) || shouldRethrowAiError(error)) {
      throw error;
    }
    // Use fallback text below.
  }

  return buildHintFallback(taskTitle);
}

export async function fetchPlaceholderAiReply(input: ChatReplyRequest): Promise<string> {
  const mode: ChatMode = input.mode ?? 'task';
  const message = cleanText(input.message, MAX_MESSAGE_LENGTH);
  const taskTitle = cleanText(input.taskTitle, MAX_TASK_TITLE_LENGTH) || 'Task';
  const resolvedMode = detectMode(message, mode);

  if (!message) {
    return resolvedMode === 'task' ? `Do one 2-minute step for "${taskTitle}" now.` : 'Please add a short message.';
  }

  try {
    const reply = await requestChat({
      taskTitle,
      taskType: input.taskType,
      taskDateISO: toValidDateISO(input.taskDateISO),
      message,
      history: sanitizeHistory(input.history),
      mode: resolvedMode,
    });
    if (reply) {
      return reply;
    }
  } catch (error) {
    if (isProRequiredError(error) || shouldRethrowAiError(error)) {
      throw error;
    }
    // Use fallback text below.
  }

  return buildChatFallback(taskTitle, resolvedMode);
}

export async function fetchDaySketchSummary(request: DaySketchSummaryRequest): Promise<string> {
  const taskDateISO = toValidDateISO(request.dateISO);
  const fallback = buildDaySketchFallback(request);

  try {
    const reply = await requestChat({
      taskTitle: `Day summary ${taskDateISO ?? (cleanText(request.dateISO, 10) || 'today')}`,
      taskType: 'daily',
      taskDateISO,
      message: buildDaySummaryMessage(request),
      mode: 'summary',
    });
    if (reply) {
      return reply;
    }
  } catch (error) {
    if (isProRequiredError(error) || shouldRethrowAiError(error)) {
      throw error;
    }
    // Use fallback text below.
  }

  return fallback;
}

export async function fetchWeekSketchSummary(request: WeekSketchSummaryRequest): Promise<string> {
  const fallback = buildWeekSketchFallback(request);

  try {
    const reply = await requestChat({
      taskTitle: `Week summary ${cleanText(request.weekLabel, 80) || 'current week'}`,
      taskType: 'daily',
      message: buildWeekSummaryMessage(request),
      mode: 'summary',
    });
    if (reply) {
      return reply;
    }
  } catch (error) {
    if (isProRequiredError(error) || shouldRethrowAiError(error)) {
      throw error;
    }
    // Use fallback text below.
  }

  return fallback;
}
