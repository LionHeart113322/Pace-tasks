import type { AppState, FreeLimitErrorCode, PlanTier } from '../types/models';
import { resolvePlanTierFromEntitlement } from './monetization';
import { getSupabaseAccessToken, getSupabaseClient, getSupabaseSession, isSupabaseConfigured } from './supabase';

const CLOUD_SYNC_ENABLED = process.env.EXPO_PUBLIC_ENABLE_CLOUD_SYNC === 'true';
const CLOUD_STATE_SCHEMA_VERSION = 1;
const MAX_STORED_STATE_BYTES = 512_000;
const STATE_SYNC_FUNCTION_NAME = (process.env.EXPO_PUBLIC_STATE_SYNC_FUNCTION_NAME ?? 'state-sync').trim() || 'state-sync';
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

type EntitlementRow = {
  plan_status?: unknown;
  allow_cloud_storage?: unknown;
  trial_ends_at?: unknown;
};

type JsonObject = Record<string, unknown>;

type StateSyncSuccessPayload = {
  state?: unknown;
  schemaVersion?: unknown;
  updatedAtISO?: unknown;
};

export class CloudSyncLimitError extends Error {
  readonly errorCode: FreeLimitErrorCode;

  constructor(errorCode: FreeLimitErrorCode) {
    super(errorCode);
    this.name = 'CloudSyncLimitError';
    this.errorCode = errorCode;
  }
}

function assertCloudSyncConfig(): void {
  if (!CLOUD_SYNC_ENABLED) {
    throw new Error('Cloud sync is disabled.');
  }
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase client config is missing.');
  }
  if (!SUPABASE_URL) {
    throw new Error('Supabase URL is missing.');
  }
}

async function requireAuthenticatedUserId(): Promise<string> {
  const session = await getSupabaseSession();
  const userId = session?.user?.id;
  if (!userId) {
    throw new Error('No authenticated Supabase session.');
  }
  return userId;
}

function getPlanStatus(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseErrorCode(payload: JsonObject | undefined): FreeLimitErrorCode | undefined {
  const rawCode = payload?.errorCode;
  if (rawCode === 'ai_pro_required') {
    return rawCode;
  }
  if (rawCode === 'important_task_pro_required') {
    return rawCode;
  }
  if (rawCode === 'daily_task_limit') {
    return rawCode;
  }
  if (rawCode === 'one_time_task_limit') {
    return rawCode;
  }
  if (rawCode === 'daily_checkin_limit') {
    return rawCode;
  }
  if (rawCode === 'per_task_reminder_limit') {
    return rawCode;
  }
  return undefined;
}

function parseErrorMessage(payload: JsonObject | undefined, status: number): string {
  const rawError = payload?.error;
  if (typeof rawError === 'string' && rawError.trim().length > 0) {
    return rawError.trim();
  }

  const rawMessage = payload?.message;
  if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
    return rawMessage.trim();
  }

  return `Cloud sync request failed with status ${status}.`;
}

function assertStoragePayload(state: AppState): void {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('State payload must be a JSON object.');
  }

  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(state)).length;
  } catch {
    throw new Error('State payload must be serializable JSON.');
  }

  if (bytes > MAX_STORED_STATE_BYTES) {
    throw new Error(`State payload is too large (max ${MAX_STORED_STATE_BYTES} bytes).`);
  }
}

async function callStateSync(payload: JsonObject): Promise<{ status: number; payload?: JsonObject }> {
  assertCloudSyncConfig();
  const accessToken = await getSupabaseAccessToken();
  if (!accessToken) {
    throw new Error('No authenticated Supabase session.');
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/${STATE_SYNC_FUNCTION_NAME}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(SUPABASE_ANON_KEY ? { apikey: SUPABASE_ANON_KEY } : {}),
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  let responsePayload: JsonObject | undefined;
  try {
    const parsed = (await response.json()) as unknown;
    responsePayload = isJsonObject(parsed) ? parsed : undefined;
  } catch {
    responsePayload = undefined;
  }

  if (!response.ok) {
    const errorCode = parseErrorCode(responsePayload);
    if (response.status === 403 && errorCode) {
      throw new CloudSyncLimitError(errorCode);
    }
    throw new Error(parseErrorMessage(responsePayload, response.status));
  }

  return {
    status: response.status,
    payload: responsePayload,
  };
}

export function isCloudSyncFeatureEnabled(): boolean {
  return CLOUD_SYNC_ENABLED;
}

export async function fetchCloudStorageEligibility(): Promise<{
  allowed: boolean;
  reason?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { allowed: false, reason: 'supabase-not-configured' };
  }

  try {
    await requireAuthenticatedUserId();
    return { allowed: true, reason: 'authenticated' };
  } catch {
    return { allowed: false, reason: 'not-authenticated' };
  }
}

export async function fetchCurrentPlanTier(): Promise<PlanTier> {
  if (!isSupabaseConfigured()) {
    return 'free';
  }

  try {
    const userId = await requireAuthenticatedUserId();
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('account_entitlements')
      .select('plan_status, allow_cloud_storage, trial_ends_at')
      .eq('user_id', userId)
      .maybeSingle<EntitlementRow>();

    if (error || !data) {
      return 'free';
    }

    return resolvePlanTierFromEntitlement({
      planStatus: getPlanStatus(data.plan_status),
      allowCloudStorage: data.allow_cloud_storage === true,
      trialEndsAtISO: typeof data.trial_ends_at === 'string' ? data.trial_ends_at : undefined,
    });
  } catch {
    return 'free';
  }
}

export async function loadCloudAppState(): Promise<{
  state: unknown | null;
  schemaVersion: number;
  updatedAtISO?: string;
}> {
  const response = await callStateSync({
    action: 'load_state',
  });

  const payload = (response.payload ?? {}) as StateSyncSuccessPayload;
  const schemaVersion =
    typeof payload.schemaVersion === 'number' && Number.isFinite(payload.schemaVersion)
      ? Math.floor(payload.schemaVersion)
      : CLOUD_STATE_SCHEMA_VERSION;

  return {
    state: payload.state ?? null,
    schemaVersion,
    updatedAtISO: typeof payload.updatedAtISO === 'string' ? payload.updatedAtISO : undefined,
  };
}

export async function saveCloudAppState(state: AppState): Promise<{ updatedAtISO?: string }> {
  assertStoragePayload(state);

  const response = await callStateSync({
    action: 'save_state',
    state,
  });

  return {
    updatedAtISO: typeof response.payload?.updatedAtISO === 'string' ? response.payload.updatedAtISO : undefined,
  };
}