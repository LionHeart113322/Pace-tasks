import { getSupabaseAccessToken, isSupabaseConfigured } from './supabase';

const AI_FUNCTION_NAME = (process.env.EXPO_PUBLIC_AI_FUNCTION_NAME ?? 'ai-assistant').trim() || 'ai-assistant';
const STT_FUNCTION_NAME = (process.env.EXPO_PUBLIC_STT_FUNCTION_NAME ?? 'speech-to-text').trim() || 'speech-to-text';
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
const AI_REQUEST_TIMEOUT_MS = 12_000;
const STT_REQUEST_TIMEOUT_MS = 15_000;

export type AiAction = 'hint' | 'chat' | 'voice-command';

type JsonObject = Record<string, unknown>;

export class AiRequestError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new AiRequestError(timeoutMessage));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  });
}

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function buildFunctionUrl(functionName?: string): string {
  if (!SUPABASE_URL) {
    throw new AiRequestError('Supabase URL is missing.');
  }
  return `${SUPABASE_URL}/functions/v1/${functionName ?? AI_FUNCTION_NAME}`;
}

async function readJsonObject(response: Response): Promise<JsonObject | undefined> {
  try {
    const payload = (await response.json()) as unknown;
    return isJsonObject(payload) ? payload : undefined;
  } catch {
    return undefined;
  }
}

function getErrorMessage(status: number, payload?: JsonObject): string {
  if (payload) {
    const errorValue = payload.error;
    if (typeof errorValue === 'string' && errorValue.trim().length > 0) {
      return errorValue.trim();
    }

    const messageValue = payload.message;
    if (typeof messageValue === 'string' && messageValue.trim().length > 0) {
      return messageValue.trim();
    }
  }

  return `AI request failed with status ${status}.`;
}

async function buildHeaders(): Promise<Record<string, string>> {
  const accessToken = await getSupabaseAccessToken().catch(() => undefined);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (SUPABASE_ANON_KEY) {
    headers.apikey = SUPABASE_ANON_KEY;
  }

  if (accessToken && accessToken.trim().length > 0) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  return headers;
}

export async function callAiAssistant(action: AiAction, payload: JsonObject): Promise<JsonObject> {
  if (!isSupabaseConfigured()) {
    throw new AiRequestError('Supabase client config is missing.');
  }

  const requestUrl = buildFunctionUrl();
  const headers = await buildHeaders();
  const response = await withTimeout(
    fetch(requestUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action,
        ...payload,
      }),
    }),
    AI_REQUEST_TIMEOUT_MS,
    'AI request timed out.'
  );

  const responsePayload = await readJsonObject(response);
  if (!response.ok) {
    throw new AiRequestError(getErrorMessage(response.status, responsePayload), response.status);
  }

  return responsePayload ?? {};
}

export async function callSpeechToText(audioBase64: string, encoding = 'WEBM_OPUS', sampleRate = 48000): Promise<string> {
  if (!isSupabaseConfigured()) {
    throw new AiRequestError('Supabase client config is missing.');
  }

  const requestUrl = buildFunctionUrl(STT_FUNCTION_NAME);
  const headers = await buildHeaders();
  const response = await withTimeout(
    fetch(requestUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        audio: audioBase64,
        encoding,
        sampleRate,
      }),
    }),
    STT_REQUEST_TIMEOUT_MS,
    'Speech-to-text request timed out.'
  );

  const responsePayload = await readJsonObject(response);
  if (!response.ok) {
    throw new AiRequestError(getErrorMessage(response.status, responsePayload), response.status);
  }

  const transcript = typeof responsePayload?.transcript === 'string' ? responsePayload.transcript.trim() : '';
  if (!transcript && responsePayload?.error) {
    throw new AiRequestError(
      typeof responsePayload.error === 'string' ? responsePayload.error : 'No speech detected.'
    );
  }

  return transcript;
}
