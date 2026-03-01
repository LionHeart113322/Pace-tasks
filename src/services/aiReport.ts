import { getSupabaseAccessToken, isSupabaseConfigured } from './supabase';

const AI_REPORT_FUNCTION_NAME = (process.env.EXPO_PUBLIC_AI_REPORT_FUNCTION_NAME ?? 'ai-report').trim() || 'ai-report';
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
const SUPPORT_EMAIL = (process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? '').trim();

type JsonRecord = Record<string, unknown>;

export type AiReportReason =
  | 'unsafe'
  | 'harassment'
  | 'hate'
  | 'sexual'
  | 'violence'
  | 'misinformation'
  | 'other';

export type SubmitAiReportInput = {
  reason: AiReportReason;
  assistantMessage: string;
  userMessageContext?: string;
  conversationId?: string;
  messageId?: string;
  screen?: string;
  appVersion?: string;
  platform?: string;
};

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function truncateText(value: unknown, maxLength: number): string | undefined {
  const normalized = cleanText(value);
  if (!normalized) {
    return undefined;
  }
  return normalized.slice(0, maxLength);
}

function parseJsonObject(value: unknown): JsonRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as JsonRecord;
}

function parseErrorMessage(payload: JsonRecord | undefined, status: number): string {
  if (payload) {
    const error = cleanText(payload.error);
    if (error) {
      return error;
    }
    const message = cleanText(payload.message);
    if (message) {
      return message;
    }
  }
  return `AI report request failed with status ${status}.`;
}

export function getAiReportSupportEmail(): string | undefined {
  return SUPPORT_EMAIL || undefined;
}

export function buildAiReportFallbackMailto(input: SubmitAiReportInput, supportEmail: string): string {
  const subject = `AI report: ${input.reason}`;
  const body = [
    `reason: ${input.reason}`,
    `screen: ${input.screen ?? 'unknown'}`,
    `platform: ${input.platform ?? 'unknown'}`,
    `appVersion: ${input.appVersion ?? 'unknown'}`,
    `conversationId: ${input.conversationId ?? 'unknown'}`,
    `messageId: ${input.messageId ?? 'unknown'}`,
    '',
    'assistantMessage:',
    input.assistantMessage,
    '',
    'userMessageContext:',
    input.userMessageContext ?? '(none)',
  ].join('\n');

  return `mailto:${encodeURIComponent(supportEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function submitAiReport(input: SubmitAiReportInput): Promise<{ reportId: string }> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase client config is missing.');
  }
  if (!SUPABASE_URL) {
    throw new Error('Supabase URL is missing.');
  }

  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) {
    throw new Error('No authenticated Supabase session.');
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/${AI_REPORT_FUNCTION_NAME}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(SUPABASE_ANON_KEY ? { apikey: SUPABASE_ANON_KEY } : {}),
    },
    body: JSON.stringify({
      reason: input.reason,
      assistantMessage: truncateText(input.assistantMessage, 2000),
      userMessageContext: truncateText(input.userMessageContext, 1200),
      conversationId: truncateText(input.conversationId, 120),
      messageId: truncateText(input.messageId, 120),
      screen: truncateText(input.screen, 80),
      appVersion: truncateText(input.appVersion, 40),
      platform: truncateText(input.platform, 24),
    }),
  });

  let payload: JsonRecord | undefined;
  try {
    payload = parseJsonObject(await response.json());
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    throw new Error(parseErrorMessage(payload, response.status));
  }

  const reportId = cleanText(payload?.reportId);
  if (!reportId) {
    throw new Error('AI report was accepted but no reportId was returned.');
  }

  return { reportId };
}
