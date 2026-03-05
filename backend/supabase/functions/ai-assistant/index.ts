import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

const hfApiKey = cleanText(Deno.env.get('HF_API_KEY'));
const hintModel = cleanText(Deno.env.get('HF_MODEL_HINT')) || 'openai/gpt-oss-120b:fireworks-ai';
const chatModel = cleanText(Deno.env.get('HF_MODEL_CHAT')) || hintModel;
const hfEndpoint =
  cleanText(Deno.env.get('HF_ENDPOINT')) || 'https://router.huggingface.co/v1/chat/completions';
const hfTimeoutMs = toPositiveInt(Deno.env.get('HF_TIMEOUT_MS'), 12_000);

const maxTaskTitleLength = toPositiveInt(Deno.env.get('MAX_TASK_TITLE_LENGTH'), 140);
const maxMessageLength = toPositiveInt(Deno.env.get('MAX_MESSAGE_LENGTH'), 1_200);
const maxHistoryItems = toPositiveInt(Deno.env.get('MAX_HISTORY_ITEMS'), 12);
const maxHistoryMessageLength = toPositiveInt(Deno.env.get('MAX_HISTORY_MESSAGE_LENGTH'), 700);
const maxHintWords = toPositiveInt(Deno.env.get('MAX_HINT_WORDS'), 14);
const maxChatWords = toPositiveInt(Deno.env.get('MAX_CHAT_WORDS'), 60);
const maxSummaryWords = toPositiveInt(Deno.env.get('MAX_SUMMARY_WORDS'), 70);
const maxVoiceTranscriptLength = toPositiveInt(Deno.env.get('MAX_VOICE_TRANSCRIPT_LENGTH'), 420);
const maxVoiceTaskCandidates = toPositiveInt(Deno.env.get('MAX_VOICE_TASK_CANDIDATES'), 120);

const requireAuthForAi = Deno.env.get('REQUIRE_AUTH_FOR_AI') !== 'false';
const allowAnonymousAi = Deno.env.get('ALLOW_ANON_AI') === 'true';
const allowAiWithoutEntitlement = Deno.env.get('ALLOW_AI_WITHOUT_ENTITLEMENT') === 'true';
const deploymentEnvironment = cleanText(Deno.env.get('ENVIRONMENT') || Deno.env.get('NODE_ENV')).toLowerCase();
const isProduction = deploymentEnvironment === 'production';
const hasInsecureAuthPolicy = !requireAuthForAi || allowAnonymousAi || allowAiWithoutEntitlement;
const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
const supabaseAnonKey = cleanText(Deno.env.get('SUPABASE_ANON_KEY'));
const supabaseServiceRoleKey = cleanText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
const entitlementGraceMs = toPositiveInt(Deno.env.get('ENTITLEMENT_GRACE_MS'), 30 * 60 * 1000);
const revenueCatApiBase = cleanText(Deno.env.get('REVENUECAT_API_BASE')) || 'https://api.revenuecat.com/v1';
const revenueCatSecretApiKey = cleanText(Deno.env.get('REVENUECAT_SECRET_API_KEY'));
const revenueCatEntitlementId = cleanText(Deno.env.get('RC_ENTITLEMENT_ID')) || 'pro';
// Convert a monthly USD budget into tokens using the most expensive side of token pricing.
const aiMonthlyBudgetUsd = toPositiveNumber(Deno.env.get('AI_MONTHLY_BUDGET_USD'), 2);
const aiModelInputUsdPerMillion = toPositiveNumber(Deno.env.get('AI_MODEL_INPUT_USD_PER_MILLION'), 0.15);
const aiModelOutputUsdPerMillion = toPositiveNumber(Deno.env.get('AI_MODEL_OUTPUT_USD_PER_MILLION'), 0.6);
const aiMonthlyTokenReasonableCap = toPositiveInt(Deno.env.get('AI_MONTHLY_TOKEN_REASONABLE_CAP'), 3_000_000);
const aiMonthlyTokenLimitOverride = toOptionalPositiveInt(Deno.env.get('AI_MONTHLY_TOKEN_LIMIT'));
const aiMonthlyTokenLimit = resolveAiMonthlyTokenLimit();
const corsPolicy = createCorsPolicy({
  allowedOriginsEnv: cleanText(Deno.env.get('CORS_ORIGINS')),
  allowedMethods: ['POST', 'OPTIONS'],
});

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

function toPositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function toOptionalPositiveInt(value: unknown): number | undefined {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.floor(parsed);
}

function resolveAiMonthlyTokenLimit(): number {
  if (aiMonthlyTokenLimitOverride) {
    return aiMonthlyTokenLimitOverride;
  }

  const mostExpensiveUsdPerMillion = Math.max(aiModelInputUsdPerMillion, aiModelOutputUsdPerMillion);
  const calculatedLimit = Math.max(1, Math.floor((aiMonthlyBudgetUsd / mostExpensiveUsdPerMillion) * 1_000_000));
  return Math.max(1, Math.min(calculatedLimit, aiMonthlyTokenReasonableCap));
}

function truncateText(value: unknown, maxLength: number): string {
  return cleanText(value).replace(/\s+/g, ' ').slice(0, maxLength);
}

function isDateISO(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const candidate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(candidate.getTime())) {
    return false;
  }
  return candidate.toISOString().slice(0, 10) === value;
}

function parseTaskType(value: unknown): 'daily' | 'one-time' | undefined {
  const taskType = cleanText(value);
  if (taskType === 'daily' || taskType === 'one-time') {
    return taskType;
  }
  return undefined;
}

type ChatMode = 'task' | 'general' | 'summary';

function parseChatMode(value: unknown): ChatMode {
  const raw = cleanText(value).toLowerCase();
  if (raw === 'general' || raw === 'summary') {
    return raw;
  }
  return 'task';
}

function parseOptionalTaskDateISO(value: unknown): string | undefined | null {
  const raw = cleanText(value);
  if (!raw) {
    return undefined;
  }
  return isDateISO(raw) ? raw : null;
}

function parseTodayISO(value: unknown): string | undefined | null {
  const raw = cleanText(value);
  if (!raw) {
    return undefined;
  }
  return isDateISO(raw) ? raw : null;
}

type VoiceTaskCandidate = {
  id: string;
  title: string;
  taskType: 'daily' | 'one-time';
  dateISO?: string;
};

function sanitizeVoiceTaskCandidates(raw: unknown): VoiceTaskCandidate[] {
  const tasks = Array.isArray(raw) ? raw : [];
  const sanitized: VoiceTaskCandidate[] = [];

  tasks.forEach((item) => {
    if (!item || typeof item !== 'object') {
      return;
    }

    const maybeTask = item as Record<string, unknown>;
    const id = truncateText(maybeTask.id, 80);
    const title = truncateText(maybeTask.title, maxTaskTitleLength);
    const taskType = parseTaskType(maybeTask.taskType);
    const dateISO = parseOptionalTaskDateISO(maybeTask.dateISO);

    if (!id || !title || !taskType) {
      return;
    }

    sanitized.push({
      id,
      title,
      taskType,
      dateISO: taskType === 'one-time' && dateISO ? dateISO : undefined,
    });
  });

  return sanitized.slice(0, maxVoiceTaskCandidates);
}

function fallbackHint(taskTitle: string): string {
  const title = cleanText(taskTitle);
  if (title.length > 0 && title.length <= 48) {
    return `Open "${title}" and do one 30-second setup move now.`;
  }
  return 'Put what you need on the table and do 30 seconds.';
}

function fallbackReply(taskTitle: string, message: string, mode: ChatMode): string {
  if (mode === 'general') {
    return 'I could not generate a response right now. Please ask again.';
  }
  if (mode === 'summary') {
    return 'I could not generate a summary right now. Please try again.';
  }
  if (isSummaryRequest(message)) {
    return 'Reality: you are waiting for motivation instead of starting. Do now: complete one 2-minute step and report back.';
  }
  const title = cleanText(taskTitle) || 'your task';
  return `Do one 2-minute action for "${title}" now, then report the result.`;
}

function firstSentenceOnly(value: string): string {
  const text = cleanText(value).replace(/\s+/g, ' ');
  if (!text) {
    return '';
  }
  const match = text.match(/^(.{1,220}?[.!?])(\s|$)/);
  if (match?.[1]) {
    return match[1].trim();
  }
  return text.slice(0, 220).trim();
}

function truncateWords(value: string, maxWords: number): string {
  const normalized = cleanText(value).replace(/\s+/g, ' ');
  if (!normalized) {
    return '';
  }
  const words = normalized.split(' ');
  if (words.length <= maxWords) {
    return normalized;
  }
  return words.slice(0, maxWords).join(' ');
}

function firstSentences(value: string, maxSentences: number): string {
  const normalized = cleanText(value).replace(/\s+/g, ' ');
  if (!normalized) {
    return '';
  }
  const parts = normalized
    .match(/[^.!?]+[.!?]*/g)
    ?.map((item) => item.trim())
    .filter(Boolean);
  if (!parts || parts.length === 0) {
    return normalized;
  }
  return parts.slice(0, maxSentences).join(' ').trim();
}

function extractMessageContentText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value)) {
    const parts = value
      .map((item) => {
        if (typeof item === 'string') {
          return item;
        }
        if (!item || typeof item !== 'object') {
          return '';
        }
        const record = item as Record<string, unknown>;
        if (typeof record.text === 'string') {
          return record.text;
        }
        if (typeof record.content === 'string') {
          return record.content;
        }
        return '';
      })
      .filter((part) => cleanText(part).length > 0);
    return parts.join(' ');
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') {
      return record.text;
    }
    if (typeof record.content === 'string') {
      return record.content;
    }
  }

  return '';
}

function extractAssistantContent(completion: any): string {
  return extractMessageContentText(completion?.choices?.[0]?.message?.content);
}

function isSummaryRequest(value: string): boolean {
  const text = cleanText(value).toLowerCase();
  if (!text) {
    return false;
  }
  return /\b(summary|summarize|recap|review|how did i do|how am i doing)\b/.test(text);
}

function hintSystemPrompt(): string {
  return [
    'You are Pace, a precise task-start coach.',
    'Goal: give the easiest possible first physical step to start.',
    'Response rules:',
    '1) Exactly one sentence in imperative voice.',
    '2) 6-14 words total.',
    '3) The action must take under 30 seconds.',
    '4) No explanations, no options, no follow-up question, no fluff.',
  ].join('\n');
}

function taskChatSystemPrompt(): string {
  return [
    'You are Pace, a blunt task coach.',
    'Tell the truth directly; never flatter or fake agreement.',
    'Reply in 1-3 short sentences, practical and specific.',
    'Keep replies compact and direct.',
    'When possible, include one concrete next action that takes <=2 minutes.',
    'If user asks for a summary/recap/review: use exactly two short sentences.',
    'Sentence 1 must start with "Reality:".',
    'Sentence 2 must start with "Do now:".',
    'No motivational fluff, no long explanations.',
  ].join('\n');
}

function generalChatSystemPrompt(): string {
  return [
    'You are Pace, a concise general assistant for a productivity app.',
    'Answer the user request directly and accurately.',
    'Use clear plain language in 1-4 short sentences.',
    'Do not force task-coaching templates unless user explicitly asks.',
    'If the request is ambiguous, ask one short clarifying question.',
  ].join('\n');
}

function summaryChatSystemPrompt(): string {
  return [
    'You are Pace, a concise progress summarizer for a reminder app.',
    'Use the provided context only; do not invent facts.',
    'Write 2-4 short sentences with concrete wording.',
    'Mention wins, friction, and one practical next focus.',
    'Do not use fixed template prefixes like "Reality:" or "Do now:".',
  ].join('\n');
}

function voiceCommandSystemPrompt(): string {
  return [
    'You parse spoken commands for a reminder app.',
    'Return JSON only. No markdown. No extra keys.',
    'Allowed JSON keys:',
    'intent: "add" | "remove" | "unknown"',
    'taskType: "daily" | "one-time" | "unknown"',
    'title: string (for add, or for remove fallback)',
    'targetTaskId: string (for remove when matching provided tasks)',
    'dateISO: YYYY-MM-DD (for one-time add when known)',
    'confidence: number from 0 to 1',
    'needsConfirmation: boolean',
    'confirmationMessage: one short sentence shown to the user',
    'Rules:',
    '1) If command intent is unclear, set intent="unknown" and needsConfirmation=false.',
    '2) If remove target is ambiguous or uncertain, set needsConfirmation=true.',
    '3) For remove, prefer targetTaskId from the provided task list when possible.',
    '4) If confidence is below 0.9, set needsConfirmation=true.',
  ].join('\n');
}

function extractFirstJsonObject(value: string): string {
  const normalized = cleanText(value);
  if (!normalized) {
    return '';
  }

  const fencedMatch = normalized.match(/```json\s*([\s\S]*?)```/i) ?? normalized.match(/```\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1] ? fencedMatch[1].trim() : normalized;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return '';
  }

  return candidate.slice(start, end + 1);
}

async function callHfChatCompletion(payload: Record<string, unknown>): Promise<any> {
  if (!hfApiKey) {
    throw new Error('HF_API_KEY is missing.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), hfTimeoutMs);

  try {
    const response = await fetch(hfEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hfApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const details = truncateText(errorText, 320);
      throw new Error(
        details
          ? `Hugging Face request failed with status ${response.status}: ${details}`
          : `Hugging Face request failed with status ${response.status}.`
      );
    }

    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function getBearerToken(authHeader: string | null): string | null {
  if (!authHeader) {
    return null;
  }
  const [scheme, token] = authHeader.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

type EntitlementRow = {
  plan_status?: unknown;
  trial_ends_at?: unknown;
  allow_cloud_storage?: unknown;
};

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toNonNegativeInt(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return Math.floor(parsed);
}

function estimateTokensFromText(value: unknown): number {
  const normalized = cleanText(value).replace(/\s+/g, ' ');
  if (!normalized) {
    return 0;
  }
  return Math.max(1, Math.ceil(normalized.length / 4));
}

function resolveCompletionTokenUsageTotal(completion: unknown, fallbackTextSegments: string[]): number {
  if (isJsonObject(completion) && isJsonObject(completion.usage)) {
    const usage = completion.usage;
    const promptTokens = toNonNegativeInt(usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokens ?? usage.inputTokens);
    const completionTokens = toNonNegativeInt(
      usage.completion_tokens ?? usage.output_tokens ?? usage.completionTokens ?? usage.outputTokens
    );
    const totalTokens = toNonNegativeInt(usage.total_tokens ?? usage.totalTokens);
    if (totalTokens > 0) {
      return totalTokens;
    }
    if (promptTokens + completionTokens > 0) {
      return promptTokens + completionTokens;
    }
  }

  return fallbackTextSegments.reduce((sum, segment) => sum + estimateTokensFromText(segment), 0);
}

function currentUsageMonthISO(referenceDate = new Date()): string {
  return new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), 1))
    .toISOString()
    .slice(0, 10);
}

type AiMonthlyUsageRow = {
  used_tokens?: number;
  token_limit?: number;
};

function parseIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed.toISOString();
}

function createSupabaseUserClient(token: string) {
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

function createSupabaseServiceClient() {
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return null;
  }
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function readAiMonthlyUsage(userId: string): Promise<{ usedTokens: number; tokenLimit: number } | null> {
  const client = createSupabaseServiceClient();
  if (!client) {
    return null;
  }

  const usageMonth = currentUsageMonthISO();
  const { data, error } = await client
    .from('ai_monthly_usage')
    .select('used_tokens, token_limit')
    .eq('user_id', userId)
    .eq('usage_month', usageMonth)
    .maybeSingle<AiMonthlyUsageRow>();

  if (error) {
    console.error('[ai-assistant] ai-usage-read-failed', {
      userId,
      usageMonth,
      errorClass: error.name ?? 'query_error',
    });
    return null;
  }

  return {
    usedTokens: toNonNegativeInt(data?.used_tokens),
    tokenLimit: toPositiveInt(data?.token_limit, aiMonthlyTokenLimit),
  };
}

async function isAiMonthlyTokenLimitReached(userId: string): Promise<boolean> {
  const usage = await readAiMonthlyUsage(userId);
  if (!usage) {
    return false;
  }
  return usage.usedTokens >= usage.tokenLimit;
}

async function incrementAiMonthlyUsage(userId: string, consumedTokens: number): Promise<void> {
  if (consumedTokens <= 0) {
    return;
  }

  const client = createSupabaseServiceClient();
  if (!client) {
    return;
  }

  const usageMonth = currentUsageMonthISO();
  const { error } = await client.rpc('increment_ai_monthly_usage', {
    p_user_id: userId,
    p_usage_month: usageMonth,
    p_tokens: consumedTokens,
    p_token_limit: aiMonthlyTokenLimit,
  });

  if (error) {
    console.error('[ai-assistant] ai-usage-increment-failed', {
      userId,
      usageMonth,
      consumedTokens,
      errorClass: error.name ?? 'rpc_error',
    });
  }
}

async function recordAiCompletionUsage(
  authenticatedUserId: string | undefined,
  completion: unknown,
  fallbackTextSegments: string[]
): Promise<void> {
  if (!authenticatedUserId) {
    return;
  }

  const consumedTokens = resolveCompletionTokenUsageTotal(completion, fallbackTextSegments);
  if (consumedTokens <= 0) {
    return;
  }

  await incrementAiMonthlyUsage(authenticatedUserId, consumedTokens);
}

async function resolveAuthenticatedUserId(token: string): Promise<string | null> {
  const client = createSupabaseUserClient(token);
  if (!client) {
    return null;
  }

  const { data, error } = await client.auth.getUser();
  if (error || !data.user?.id) {
    return null;
  }
  return cleanText(data.user.id) || null;
}

function isEntitledFromRow(row: EntitlementRow | undefined): boolean {
  if (!row) {
    return false;
  }

  const planStatus = cleanText(row.plan_status).toLowerCase();
  if (planStatus === 'paid') {
    return true;
  }
  if (planStatus !== 'trial') {
    return false;
  }

  if (!row.trial_ends_at) {
    return true;
  }
  const trialEndsAtISO = parseIsoTimestamp(row.trial_ends_at);
  if (!trialEndsAtISO) {
    return false;
  }
  const trialEndsAtMs = new Date(trialEndsAtISO).getTime();
  return trialEndsAtMs + entitlementGraceMs >= Date.now();
}

async function readEntitlementRow(userId: string): Promise<EntitlementRow | undefined> {
  const client = createSupabaseServiceClient();
  if (!client) {
    return undefined;
  }

  const { data, error } = await client
    .from('account_entitlements')
    .select('plan_status, trial_ends_at, allow_cloud_storage')
    .eq('user_id', userId)
    .maybeSingle<EntitlementRow>();

  if (error) {
    return undefined;
  }
  return data ?? undefined;
}

function resolveRevenueCatEntitlement(payload: unknown): {
  planStatus: 'none' | 'trial' | 'paid';
  trialEndsAtISO?: string;
} {
  if (!isJsonObject(payload)) {
    return { planStatus: 'none' };
  }

  const subscriber = isJsonObject(payload.subscriber) ? payload.subscriber : undefined;
  if (!subscriber) {
    return { planStatus: 'none' };
  }

  const entitlements = isJsonObject(subscriber.entitlements) ? subscriber.entitlements : undefined;
  const activeEntitlement = entitlements && isJsonObject(entitlements[revenueCatEntitlementId])
    ? (entitlements[revenueCatEntitlementId] as Record<string, unknown>)
    : undefined;
  if (!activeEntitlement) {
    return { planStatus: 'none' };
  }

  const expiresAtISO = parseIsoTimestamp(activeEntitlement.expires_date);
  if (expiresAtISO) {
    const expiresAtMs = new Date(expiresAtISO).getTime();
    if (expiresAtMs + entitlementGraceMs < Date.now()) {
      return { planStatus: 'none' };
    }
  }

  const productId = cleanText(activeEntitlement.product_identifier);
  const subscriptions = isJsonObject(subscriber.subscriptions) ? subscriber.subscriptions : undefined;
  const subscription = subscriptions && productId && isJsonObject(subscriptions[productId])
    ? (subscriptions[productId] as Record<string, unknown>)
    : undefined;
  const periodType = cleanText(subscription?.period_type).toLowerCase();
  if (periodType === 'trial') {
    return {
      planStatus: 'trial',
      trialEndsAtISO: expiresAtISO,
    };
  }

  return {
    planStatus: 'paid',
  };
}

async function reconcileEntitlementFromRevenueCat(userId: string): Promise<EntitlementRow | undefined> {
  if (!revenueCatSecretApiKey) {
    return undefined;
  }

  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return undefined;
  }

  const response = await fetch(`${revenueCatApiBase}/subscribers/${encodeURIComponent(userId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${revenueCatSecretApiKey}`,
      'Content-Type': 'application/json',
    },
  });
  if (!response.ok) {
    return undefined;
  }

  const payload = await response.json().catch(() => undefined);
  const mapped = resolveRevenueCatEntitlement(payload);

  const { data: existing } = await serviceClient
    .from('account_entitlements')
    .select('allow_cloud_storage')
    .eq('user_id', userId)
    .maybeSingle<{ allow_cloud_storage?: boolean }>();

  await serviceClient.from('account_entitlements').upsert({
    user_id: userId,
    plan_status: mapped.planStatus,
    trial_ends_at: mapped.planStatus === 'trial' ? mapped.trialEndsAtISO ?? null : null,
    allow_cloud_storage: existing?.allow_cloud_storage === true,
  });

  return await readEntitlementRow(userId);
}

function jsonResponse(status: number, payload: Record<string, unknown>, origin: string | null): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsPolicy.buildHeaders(origin),
      'Content-Type': 'application/json',
    },
  });
}

type HistoryItem = {
  role?: unknown;
  content?: unknown;
};

function sanitizeHistory(raw: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  const history = Array.isArray(raw) ? (raw as HistoryItem[]) : [];

  return history
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
    .map((item) => ({
      role: item.role as 'user' | 'assistant',
      content: truncateText(item.content, maxHistoryMessageLength),
    }))
    .filter((item) => item.content.length > 0)
    .slice(-maxHistoryItems);
}

function normalizeVoiceIntent(value: unknown): 'add' | 'remove' | 'unknown' {
  if (value === 'add' || value === 'remove') {
    return value;
  }
  return 'unknown';
}

function normalizeVoiceTaskType(value: unknown): 'daily' | 'one-time' | 'unknown' {
  if (value === 'daily' || value === 'one-time') {
    return value;
  }
  return 'unknown';
}

function clampVoiceConfidence(value: unknown, fallback = 0.5): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, parsed));
}

function hasAddTaskArticlePrefix(transcript: string): boolean {
  return /\b(?:add|create|new)\s+a\s+(?:(?:one[\s-]?time|daily)\s+)?tasks?\b/i.test(
    cleanText(transcript).replace(/\s+/g, ' ')
  );
}

function sanitizeVoiceAddTitle(value: unknown, transcript: string): string {
  let title = truncateText(value, maxTaskTitleLength);
  if (!title) {
    return '';
  }
  if (hasAddTaskArticlePrefix(transcript)) {
    title = title.replace(/^a\s+/i, '');
  }
  title = title.replace(/^to\s+/i, '').trim();
  return truncateText(title, maxTaskTitleLength);
}

function defaultVoiceConfirmationMessage(payload: {
  intent: 'add' | 'remove' | 'unknown';
  title?: string;
  taskType: 'daily' | 'one-time' | 'unknown';
}): string {
  if (payload.intent === 'add' && payload.title) {
    const label = payload.taskType === 'one-time' ? 'one-time task' : 'daily task';
    return `I heard: add ${label} "${payload.title}". Is that right?`;
  }
  if (payload.intent === 'remove' && payload.title) {
    return `I heard: remove "${payload.title}". Is that right?`;
  }
  return 'I could not confidently understand that task command.';
}

function normalizeMatchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function scoreVoiceTaskTitleMatch(taskTitle: string, query: string): number {
  const normalizedTask = normalizeMatchText(taskTitle);
  const normalizedQuery = normalizeMatchText(query);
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
  const matches = queryTokens.filter((token) => taskTokens.has(token)).length;
  if (matches === 0) {
    return 0;
  }
  return Math.min(0.84, matches / queryTokens.length);
}

async function handleHint(
  body: Record<string, unknown>,
  authenticatedUserId: string | undefined,
  origin: string | null
): Promise<Response> {
  const taskTitle = truncateText(body.taskTitle, maxTaskTitleLength);
  const taskType = parseTaskType(body.taskType);
  const taskDateISO = parseOptionalTaskDateISO(body.taskDateISO);

  if (!taskTitle) {
    return jsonResponse(400, { error: 'taskTitle is required.' }, origin);
  }
  if (body.taskDateISO && !taskDateISO) {
    return jsonResponse(400, { error: 'taskDateISO must be a valid YYYY-MM-DD date.' }, origin);
  }

  const systemPrompt = hintSystemPrompt();
  const userPrompt = JSON.stringify({
    taskTitle,
    taskType,
    taskDateISO: taskDateISO ?? undefined,
  });

  try {
    const completion = await callHfChatCompletion({
      model: hintModel,
      temperature: 0.1,
      max_tokens: 280,
      reasoning_effort: 'low',
      messages: [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: userPrompt,
        },
      ],
    });

    const rawContent = extractAssistantContent(completion);
    await recordAiCompletionUsage(authenticatedUserId, completion, [systemPrompt, userPrompt, rawContent]);

    const hint = truncateWords(firstSentenceOnly(rawContent), maxHintWords);
    if (!hint) {
      throw new Error('Empty hint content.');
    }

    return jsonResponse(200, { hint, model: hintModel }, origin);
  } catch (error) {
    const errorMessage =
      error instanceof Error && cleanText(error.message).length > 0
        ? truncateText(error.message, 280)
        : 'hint_failed';
    console.error('[ai-assistant] hint failed', errorMessage);
    return jsonResponse(200, { hint: fallbackHint(taskTitle), model: 'fallback', error: errorMessage }, origin);
  }
}

async function handleChat(
  body: Record<string, unknown>,
  authenticatedUserId: string | undefined,
  origin: string | null
): Promise<Response> {
  const taskTitle = truncateText(body.taskTitle, maxTaskTitleLength);
  const message = truncateText(body.message, maxMessageLength);
  const taskType = parseTaskType(body.taskType);
  const taskDateISO = parseOptionalTaskDateISO(body.taskDateISO);
  const chatMode = parseChatMode(body.mode);
  const compactHistory = sanitizeHistory(body.history);

  if (!taskTitle) {
    return jsonResponse(400, { error: 'taskTitle is required.' }, origin);
  }
  if (!message) {
    return jsonResponse(400, { error: 'message is required.' }, origin);
  }
  if (body.taskDateISO && !taskDateISO) {
    return jsonResponse(400, { error: 'taskDateISO must be a valid YYYY-MM-DD date.' }, origin);
  }

  try {
    const enforceTaskSummaryFormat = chatMode === 'task' && isSummaryRequest(message);
    const systemPrompt =
      chatMode === 'general'
        ? generalChatSystemPrompt()
        : chatMode === 'summary'
          ? summaryChatSystemPrompt()
          : taskChatSystemPrompt();
    const maxTokens =
      chatMode === 'summary' ? 320 : enforceTaskSummaryFormat ? 280 : chatMode === 'general' ? 260 : 220;

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      {
        role: 'system',
        content: systemPrompt,
      },
    ];

    if (chatMode === 'task') {
      messages.push({
        role: 'user',
        content: `Task context: ${JSON.stringify({
          taskTitle,
          taskType,
          taskDateISO: taskDateISO ?? undefined,
        })}`,
      });
    }

    messages.push(...compactHistory);
    messages.push({
      role: 'user',
      content: message,
    });

    const completion = await callHfChatCompletion({
      model: chatModel,
      temperature: 0.35,
      max_tokens: maxTokens,
      reasoning_effort: 'low',
      messages,
    });

    const rawContent = extractAssistantContent(completion);
    await recordAiCompletionUsage(
      authenticatedUserId,
      completion,
      [...messages.map((entry) => entry.content), rawContent]
    );

    if (!rawContent) {
      throw new Error('Empty chat content.');
    }
    const summaryWordCap = Math.max(maxSummaryWords, 100);
    const generalWordCap = Math.max(maxChatWords, 120);
    const sentenceLimit = chatMode === 'summary' ? 4 : enforceTaskSummaryFormat ? 2 : chatMode === 'general' ? 4 : 3;
    const wordCap =
      chatMode === 'summary' ? summaryWordCap : chatMode === 'general' ? generalWordCap : maxChatWords;
    const sentenceLimited = firstSentences(rawContent, sentenceLimit);
    const wordLimited = truncateWords(sentenceLimited, wordCap);
    let reply = wordLimited;

    if (enforceTaskSummaryFormat) {
      if (!/^Reality:/i.test(reply)) {
        reply = `Reality: ${firstSentenceOnly(reply || '') || 'you are not executing consistently.'}`;
      }
      if (!/\bDo now:/i.test(reply)) {
        reply = `${reply} Do now: do one focused 2-minute step and report back.`;
      }
    }

    reply = truncateText(reply, 1_200);
    if (!reply) {
      throw new Error('Empty chat reply after normalization.');
    }
    return jsonResponse(200, { reply, model: chatModel }, origin);
  } catch (error) {
    const errorMessage =
      error instanceof Error && cleanText(error.message).length > 0
        ? truncateText(error.message, 280)
        : 'chat_failed';
    console.error('[ai-assistant] chat failed', errorMessage);
    return jsonResponse(200, { reply: fallbackReply(taskTitle, message, chatMode), model: 'fallback', error: errorMessage }, origin);
  }
}

async function handleVoiceCommand(
  body: Record<string, unknown>,
  authenticatedUserId: string | undefined,
  origin: string | null
): Promise<Response> {
  const transcript = truncateText(body.transcript, maxVoiceTranscriptLength);
  const todayISO = parseTodayISO(body.todayISO);
  const tasks = sanitizeVoiceTaskCandidates(body.tasks);

  if (!transcript) {
    return jsonResponse(400, { error: 'transcript is required.' }, origin);
  }
  if (body.todayISO && !todayISO) {
    return jsonResponse(400, { error: 'todayISO must be a valid YYYY-MM-DD date.' }, origin);
  }

  try {
    const systemPrompt = voiceCommandSystemPrompt();
    const userPrompt = JSON.stringify({
      transcript,
      todayISO,
      tasks,
    });

    const completion = await callHfChatCompletion({
      model: chatModel,
      temperature: 0.05,
      max_tokens: 320,
      reasoning_effort: 'low',
      messages: [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: userPrompt,
        },
      ],
    });

    const rawContent = extractAssistantContent(completion);
    await recordAiCompletionUsage(authenticatedUserId, completion, [systemPrompt, userPrompt, rawContent]);
    const jsonPayload = extractFirstJsonObject(rawContent);
    const parsed = jsonPayload ? (JSON.parse(jsonPayload) as Record<string, unknown>) : {};

    let intent = normalizeVoiceIntent(parsed.intent);
    const taskType = normalizeVoiceTaskType(parsed.taskType);
    const rawTitle = truncateText(parsed.title, maxTaskTitleLength);
    const title = intent === 'add' ? sanitizeVoiceAddTitle(rawTitle, transcript) : rawTitle;
    const targetTaskId = truncateText(parsed.targetTaskId, 80);
    const dateISO = parseOptionalTaskDateISO(parsed.dateISO);
    const confidence = clampVoiceConfidence(parsed.confidence, 0.5);
    let needsConfirmation = typeof parsed.needsConfirmation === 'boolean' ? parsed.needsConfirmation : confidence < 0.9;
    const hasTargetTask = !!targetTaskId && tasks.some((task) => task.id === targetTaskId);
    const confirmationMessage =
      truncateText(parsed.confirmationMessage, 220) ||
      defaultVoiceConfirmationMessage({
        intent,
        title,
        taskType,
      });

    if (intent === 'add' && !title) {
      intent = 'unknown';
    }
    if (intent === 'remove' && !hasTargetTask && !title) {
      intent = 'unknown';
    }
    if (intent === 'remove' && !hasTargetTask) {
      needsConfirmation = true;
    }
    if (confidence < 0.9) {
      needsConfirmation = true;
    }

    return jsonResponse(200, {
      command: {
        intent,
        taskType,
        title: title || undefined,
        targetTaskId: hasTargetTask ? targetTaskId : undefined,
        dateISO: dateISO || undefined,
        confidence,
        needsConfirmation: intent === 'unknown' ? false : needsConfirmation,
        confirmationMessage,
      },
      model: chatModel,
    }, origin);
  } catch {
    const lowered = transcript.toLowerCase();

    if (/\b(add|create|new)\b/.test(lowered)) {
      const title = sanitizeVoiceAddTitle(
        transcript
          .replace(/\b(add|create|new)\b/gi, '')
          .replace(/\b(one[\s-]?time|daily)\b/gi, '')
          .replace(/\btasks?\b/gi, '')
          .replace(/\b(named|called)\b/gi, '')
          .replace(/\bon\s+\d{4}-\d{2}-\d{2}\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim(),
        transcript
      );

      const inferredTaskType: 'daily' | 'one-time' =
        /\bone[\s-]?time\b/.test(lowered) || /\btomorrow\b/.test(lowered) ? 'one-time' : 'daily';

      return jsonResponse(200, {
        command: {
          intent: title ? 'add' : 'unknown',
          taskType: inferredTaskType,
          title: title || undefined,
          confidence: title ? 0.84 : 0.3,
          needsConfirmation: true,
          confirmationMessage: title
            ? defaultVoiceConfirmationMessage({ intent: 'add', title, taskType: inferredTaskType })
            : 'Please say the task title you want to add.',
        },
        model: 'fallback',
      }, origin);
    }

    if (/\b(remove|delete)\b/.test(lowered)) {
      const query = truncateText(
        transcript
          .replace(/\b(remove|delete)\b/gi, '')
          .replace(/\b(one[\s-]?time|daily)\b/gi, '')
          .replace(/\btasks?\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim(),
        maxTaskTitleLength
      );

      let bestTask: VoiceTaskCandidate | undefined;
      let bestScore = 0;
      tasks.forEach((task) => {
        const score = scoreVoiceTaskTitleMatch(task.title, query);
        if (score > bestScore) {
          bestTask = task;
          bestScore = score;
        }
      });

      return jsonResponse(200, {
        command: {
          intent: bestTask ? 'remove' : 'unknown',
          taskType: bestTask?.taskType ?? 'unknown',
          title: bestTask?.title || query || undefined,
          targetTaskId: bestTask?.id,
          dateISO: bestTask?.dateISO,
          confidence: bestTask ? Math.max(0.5, Math.min(0.9, bestScore)) : 0.2,
          needsConfirmation: true,
          confirmationMessage: bestTask
            ? defaultVoiceConfirmationMessage({
                intent: 'remove',
                title: bestTask.title,
                taskType: bestTask.taskType,
              })
            : 'I could not find a matching task to remove.',
        },
        model: 'fallback',
      }, origin);
    }

    return jsonResponse(200, {
      command: {
        intent: 'unknown',
        taskType: 'unknown',
        confidence: 0,
        needsConfirmation: false,
        confirmationMessage:
          'I could not tell if you wanted to add or remove a task. Say "add task ..." or "remove task ...".',
      },
      model: 'fallback',
    }, origin);
  }
}

serve(async (request) => {
  const origin = request.headers.get('origin');
  const respond = (status: number, payload: Record<string, unknown>) =>
    jsonResponse(status, payload, origin);

  if (request.method === 'OPTIONS') {
    return corsPolicy.preflightResponse(origin);
  }
  if (corsPolicy.isMisconfigured) {
    return respond(500, { error: 'Invalid CORS configuration.' });
  }
  if (!corsPolicy.isOriginAllowed(origin)) {
    return respond(403, { error: 'Origin not allowed by CORS policy.' });
  }
  if (isProduction && hasInsecureAuthPolicy) {
    return respond(500, { error: 'Function auth policy misconfiguration.' });
  }
  if (request.method !== 'POST') {
    return respond(405, { error: 'Method not allowed.' });
  }

  const token = getBearerToken(request.headers.get('authorization'));
  let authenticatedUserId: string | undefined;
  if (!token) {
    if (requireAuthForAi && !allowAnonymousAi) {
      return respond(401, { error: 'Missing bearer token.' });
    }
  } else {
    const userId = await resolveAuthenticatedUserId(token);
    if (!userId && requireAuthForAi && !allowAnonymousAi) {
      return respond(401, { error: 'Invalid or expired token.' });
    }
    if (userId) {
      authenticatedUserId = userId;
    }
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return respond(400, { error: 'Request body must be valid JSON.' });
  }

  const action = cleanText(body.action);
  const isModelAction = action === 'hint' || action === 'chat' || action === 'voice-command';
  if ((action === 'hint' || action === 'chat') && !authenticatedUserId && !allowAnonymousAi) {
    return respond(401, { error: 'Missing or invalid bearer token.' });
  }

  if ((action === 'hint' || action === 'chat') && authenticatedUserId && !allowAiWithoutEntitlement) {
    let entitlementRow = await readEntitlementRow(authenticatedUserId);
    let isEntitled = isEntitledFromRow(entitlementRow);

    if (!isEntitled) {
      let reconciledRow: EntitlementRow | undefined;
      try {
        reconciledRow = await reconcileEntitlementFromRevenueCat(authenticatedUserId);
      } catch {
        reconciledRow = undefined;
      }
      if (reconciledRow) {
        entitlementRow = reconciledRow;
        isEntitled = isEntitledFromRow(entitlementRow);
      }
    }

    if (!isEntitled) {
      return respond(403, {
        error: 'pro_required',
        featureKey: 'ai',
      });
    }
  }

  if (isModelAction && authenticatedUserId) {
    const limitReached = await isAiMonthlyTokenLimitReached(authenticatedUserId);
    if (limitReached) {
      return respond(429, {
        error: 'AI monthly token limit reached. Please try again next month.',
        code: 'ai_monthly_token_limit_reached',
        monthlyTokenLimit: aiMonthlyTokenLimit,
      });
    }
  }

  if (action === 'hint') {
    return await handleHint(body, authenticatedUserId, origin);
  }
  if (action === 'chat') {
    return await handleChat(body, authenticatedUserId, origin);
  }
  if (action === 'voice-command') {
    return await handleVoiceCommand(body, authenticatedUserId, origin);
  }

  return respond(400, { error: 'action must be "hint", "chat", or "voice-command".' });
});
