import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
const supabaseAnonKey = cleanText(Deno.env.get('SUPABASE_ANON_KEY'));
const supabaseServiceRoleKey = cleanText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
const maxStoredStateBytes = toPositiveInt(Deno.env.get('MAX_STORED_STATE_BYTES'), 512_000);
const cloudStateSchemaVersion = toPositiveInt(Deno.env.get('CLOUD_STATE_SCHEMA_VERSION'), 1);
const entitlementGraceMs = toPositiveInt(Deno.env.get('ENTITLEMENT_GRACE_MS'), 30 * 60 * 1000);
const revenueCatApiBase = cleanText(Deno.env.get('REVENUECAT_API_BASE')) || 'https://api.revenuecat.com/v1';
const revenueCatSecretApiKey = cleanText(Deno.env.get('REVENUECAT_SECRET_API_KEY'));
const revenueCatEntitlementId = cleanText(Deno.env.get('RC_ENTITLEMENT_ID')) || 'pro';

type FreeLimitErrorCode =
  | 'important_task_pro_required'
  | 'daily_task_limit'
  | 'one_time_task_limit'
  | 'daily_checkin_limit'
  | 'per_task_reminder_limit';

type EntitlementRow = {
  plan_status?: unknown;
  trial_ends_at?: unknown;
  allow_cloud_storage?: unknown;
};

type UserStateRow = {
  state_json?: unknown;
  schema_version?: unknown;
  updated_at?: unknown;
};

type TaskShape = {
  id: string;
  type: 'daily' | 'one-time';
  important: boolean;
  dueTime?: unknown;
  remindersEnabled: boolean;
  reminderCount: number;
  dateISO?: string;
};

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const corsPolicy = createCorsPolicy({
  allowedOriginsEnv: cleanText(Deno.env.get('CORS_ORIGINS')),
  allowedMethods: ['POST', 'OPTIONS'],
});

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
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

function jsonResponse(status: number, payload: Record<string, unknown>, origin: string | null): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsPolicy.buildHeaders(origin),
      'Content-Type': 'application/json',
    },
  });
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

async function readEntitlementRow(serviceClient: ReturnType<typeof createSupabaseServiceClient>, userId: string): Promise<EntitlementRow | undefined> {
  if (!serviceClient) {
    return undefined;
  }

  const { data, error } = await serviceClient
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
  const entitlement = entitlements && isJsonObject(entitlements[revenueCatEntitlementId])
    ? (entitlements[revenueCatEntitlementId] as Record<string, unknown>)
    : undefined;
  if (!entitlement) {
    return { planStatus: 'none' };
  }

  const expiresAtISO = parseIsoTimestamp(entitlement.expires_date);
  if (expiresAtISO) {
    const expiresAtMs = new Date(expiresAtISO).getTime();
    if (expiresAtMs + entitlementGraceMs < Date.now()) {
      return { planStatus: 'none' };
    }
  }

  const productId = cleanText(entitlement.product_identifier);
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

async function reconcileEntitlementFromRevenueCat(
  serviceClient: ReturnType<typeof createSupabaseServiceClient>,
  userId: string
): Promise<EntitlementRow | undefined> {
  if (!serviceClient || !revenueCatSecretApiKey) {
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

  return await readEntitlementRow(serviceClient, userId);
}

function assertStatePayload(state: unknown): Record<string, unknown> {
  if (!isJsonObject(state)) {
    throw new Error('State payload must be a JSON object.');
  }

  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(state)).length;
  } catch {
    throw new Error('State payload must be serializable JSON.');
  }

  if (bytes > maxStoredStateBytes) {
    throw new Error(`State payload is too large (max ${maxStoredStateBytes} bytes).`);
  }

  return state;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asObject(value: unknown): Record<string, unknown> {
  return isJsonObject(value) ? value : {};
}

function hasDueTime(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  return Number.isFinite(Number(value.hour)) && Number.isFinite(Number(value.minute));
}

function normalizeTask(value: unknown): TaskShape | null {
  if (!isJsonObject(value)) {
    return null;
  }

  const id = cleanText(value.id);
  const typeRaw = cleanText(value.type);
  const type = typeRaw === 'daily' || typeRaw === 'one-time' ? typeRaw : undefined;
  if (!id || !type) {
    return null;
  }

  const reminderCount = Number(value.reminderCount);
  return {
    id,
    type,
    important: value.important === true,
    dueTime: value.dueTime,
    remindersEnabled: value.remindersEnabled === true,
    reminderCount: Number.isFinite(reminderCount) ? Math.max(0, Math.floor(reminderCount)) : 0,
    dateISO: type === 'one-time' ? cleanText(value.dateISO) : undefined,
  };
}

function normalizeDailyTasks(state: Record<string, unknown>): TaskShape[] {
  return asArray(state.dailyTasks)
    .map((task) => normalizeTask(task))
    .filter((task): task is TaskShape => Boolean(task && task.type === 'daily'));
}

function normalizeOneTimeTasks(state: Record<string, unknown>): TaskShape[] {
  return asArray(state.oneTimeTasks)
    .map((task) => normalizeTask(task))
    .filter((task): task is TaskShape => Boolean(task && task.type === 'one-time'));
}

function getCheckinTimesCount(state: Record<string, unknown>): number {
  const settings = asObject(state.settings);
  return asArray(settings.checkinTimes).length;
}

function isOneTimeTaskCompleted(state: Record<string, unknown>, task: TaskShape): boolean {
  if (!task.dateISO) {
    return false;
  }
  const logsByDate = asObject(state.logsByDate);
  const dateLog = asObject(logsByDate[task.dateISO]);
  const oneTimeStates = asObject(dateLog.oneTimeTaskStates);
  return cleanText(oneTimeStates[task.id]) === 'completed';
}

function countActiveOneTimeTasks(state: Record<string, unknown>): number {
  return normalizeOneTimeTasks(state).reduce((count, task) => {
    return isOneTimeTaskCompleted(state, task) ? count : count + 1;
  }, 0);
}

function reminderRuleApplies(taskType: 'daily' | 'one-time', dueTime: unknown, remindersEnabled: boolean): boolean {
  if (!remindersEnabled) {
    return false;
  }
  if (!hasDueTime(dueTime)) {
    return false;
  }
  return taskType === 'daily' || taskType === 'one-time';
}

function resolveDailyOverrideValue<T>(override: Record<string, unknown> | undefined, key: string, fallback: T): T {
  if (!override || !(key in override)) {
    return fallback;
  }
  return (override[key] as T) ?? fallback;
}

function resolvesToImportant(baseTask: TaskShape | undefined, override: Record<string, unknown> | undefined): boolean {
  const baseImportant = baseTask?.important === true;
  if (!override || !("important" in override)) {
    return baseImportant;
  }
  return override.important === true;
}

function resolveDailyReminderSnapshot(payload: {
  baseTask: TaskShape | undefined;
  override?: Record<string, unknown>;
}): {
  dueTime: unknown;
  remindersEnabled: boolean;
  reminderCount: number;
} {
  const { baseTask, override } = payload;

  const dueTime = resolveDailyOverrideValue(override, 'dueTime', baseTask?.dueTime);
  const remindersEnabled = resolveDailyOverrideValue(override, 'remindersEnabled', baseTask?.remindersEnabled === true) === true;
  const rawReminderCount = resolveDailyOverrideValue(override, 'reminderCount', baseTask?.reminderCount ?? 0);
  const reminderCount = Number.isFinite(Number(rawReminderCount)) ? Math.max(0, Math.floor(Number(rawReminderCount))) : 0;

  return {
    dueTime,
    remindersEnabled,
    reminderCount,
  };
}

function violatesPerTaskReminderLimit(payload: {
  taskType: 'daily' | 'one-time';
  nextDueTime: unknown;
  nextRemindersEnabled: boolean;
  nextReminderCount: number;
  previousDueTime: unknown;
  previousRemindersEnabled: boolean;
  previousReminderCount: number;
}): boolean {
  const nextApplies = reminderRuleApplies(payload.taskType, payload.nextDueTime, payload.nextRemindersEnabled);
  if (!nextApplies) {
    return false;
  }

  if (payload.nextReminderCount <= 1) {
    return false;
  }

  const previousApplies = reminderRuleApplies(payload.taskType, payload.previousDueTime, payload.previousRemindersEnabled);
  if (!previousApplies) {
    return true;
  }

  return payload.nextReminderCount > payload.previousReminderCount;
}

function validateFreeLimits(previousState: Record<string, unknown>, nextState: Record<string, unknown>): FreeLimitErrorCode | undefined {
  const previousCheckinCount = getCheckinTimesCount(previousState);
  const nextCheckinCount = getCheckinTimesCount(nextState);
  if (nextCheckinCount > 2 && nextCheckinCount > previousCheckinCount) {
    return 'daily_checkin_limit';
  }

  const previousDailyCount = normalizeDailyTasks(previousState).length;
  const nextDailyCount = normalizeDailyTasks(nextState).length;
  if (nextDailyCount > 7 && nextDailyCount > previousDailyCount) {
    return 'daily_task_limit';
  }

  const previousOneTimeActiveCount = countActiveOneTimeTasks(previousState);
  const nextOneTimeActiveCount = countActiveOneTimeTasks(nextState);
  if (nextOneTimeActiveCount > 7 && nextOneTimeActiveCount > previousOneTimeActiveCount) {
    return 'one_time_task_limit';
  }

  const previousDailyById = new Map(normalizeDailyTasks(previousState).map((task) => [task.id, task]));
  const nextDailyById = new Map(normalizeDailyTasks(nextState).map((task) => [task.id, task]));
  const previousOneTimeById = new Map(normalizeOneTimeTasks(previousState).map((task) => [task.id, task]));
  const nextOneTimeById = new Map(normalizeOneTimeTasks(nextState).map((task) => [task.id, task]));

  for (const task of nextDailyById.values()) {
    const previousTask = previousDailyById.get(task.id);
    if (task.important && !(previousTask?.important === true)) {
      return 'important_task_pro_required';
    }
    if (
      violatesPerTaskReminderLimit({
        taskType: 'daily',
        nextDueTime: task.dueTime,
        nextRemindersEnabled: task.remindersEnabled,
        nextReminderCount: task.reminderCount,
        previousDueTime: previousTask?.dueTime,
        previousRemindersEnabled: previousTask?.remindersEnabled === true,
        previousReminderCount: previousTask?.reminderCount ?? 0,
      })
    ) {
      return 'per_task_reminder_limit';
    }
  }

  for (const task of nextOneTimeById.values()) {
    const previousTask = previousOneTimeById.get(task.id);
    if (task.important && !(previousTask?.important === true)) {
      return 'important_task_pro_required';
    }
    if (
      violatesPerTaskReminderLimit({
        taskType: 'one-time',
        nextDueTime: task.dueTime,
        nextRemindersEnabled: task.remindersEnabled,
        nextReminderCount: task.reminderCount,
        previousDueTime: previousTask?.dueTime,
        previousRemindersEnabled: previousTask?.remindersEnabled === true,
        previousReminderCount: previousTask?.reminderCount ?? 0,
      })
    ) {
      return 'per_task_reminder_limit';
    }
  }

  const previousOverridesByDate = asObject(previousState.dailyTaskOverridesByDate);
  const nextOverridesByDate = asObject(nextState.dailyTaskOverridesByDate);

  for (const [dateISO, nextByTaskRaw] of Object.entries(nextOverridesByDate)) {
    const nextByTask = asObject(nextByTaskRaw);
    const previousByTask = asObject(previousOverridesByDate[dateISO]);

    for (const [taskId, nextOverrideRaw] of Object.entries(nextByTask)) {
      const nextOverride = asObject(nextOverrideRaw);
      const previousOverride = asObject(previousByTask[taskId]);
      const nextBaseTask = nextDailyById.get(taskId);
      const previousBaseTask = previousDailyById.get(taskId);

      const nextImportant = resolvesToImportant(nextBaseTask, nextOverride);
      const previousImportant = resolvesToImportant(previousBaseTask, previousOverride);
      if (nextImportant && !previousImportant) {
        return 'important_task_pro_required';
      }

      const nextReminder = resolveDailyReminderSnapshot({
        baseTask: nextBaseTask,
        override: nextOverride,
      });
      const previousReminder = resolveDailyReminderSnapshot({
        baseTask: previousBaseTask,
        override: previousOverride,
      });

      if (
        violatesPerTaskReminderLimit({
          taskType: 'daily',
          nextDueTime: nextReminder.dueTime,
          nextRemindersEnabled: nextReminder.remindersEnabled,
          nextReminderCount: nextReminder.reminderCount,
          previousDueTime: previousReminder.dueTime,
          previousRemindersEnabled: previousReminder.remindersEnabled,
          previousReminderCount: previousReminder.reminderCount,
        })
      ) {
        return 'per_task_reminder_limit';
      }
    }
  }

  return undefined;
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
  if (request.method !== 'POST') {
    return respond(405, { error: 'Method not allowed.' });
  }

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
    return respond(500, { error: 'Supabase function secrets are missing.' });
  }

  const token = getBearerToken(request.headers.get('authorization'));
  if (!token) {
    return respond(401, { error: 'Missing bearer token.' });
  }

  const authenticatedUserId = await resolveAuthenticatedUserId(token);
  if (!authenticatedUserId) {
    return respond(401, { error: 'Invalid or expired token.' });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = isJsonObject(parsed) ? parsed : {};
  } catch {
    return respond(400, { error: 'Request body must be valid JSON.' });
  }

  const action = cleanText(body.action);
  const serviceClient = createSupabaseServiceClient();
  if (!serviceClient) {
    return respond(500, { error: 'Supabase service role client is unavailable.' });
  }

  if (action === 'load_state') {
    const { data, error } = await serviceClient
      .from('user_app_state')
      .select('state_json, schema_version, updated_at')
      .eq('user_id', authenticatedUserId)
      .maybeSingle<UserStateRow>();

    if (error) {
      return respond(500, { error: 'Cloud state fetch failed.' });
    }

    const schemaVersion =
      typeof data?.schema_version === 'number' && Number.isFinite(data.schema_version)
        ? Math.floor(data.schema_version)
        : cloudStateSchemaVersion;

    return respond(200, {
      state: data?.state_json ?? null,
      schemaVersion,
      updatedAtISO: typeof data?.updated_at === 'string' ? data.updated_at : undefined,
    });
  }

  if (action !== 'save_state') {
    return respond(400, { error: 'action must be "load_state" or "save_state".' });
  }

  let nextState: Record<string, unknown>;
  try {
    nextState = assertStatePayload(body.state);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'State payload is invalid.';
    return respond(400, { error: message });
  }

  const { data: currentStateRow, error: currentStateError } = await serviceClient
    .from('user_app_state')
    .select('state_json')
    .eq('user_id', authenticatedUserId)
    .maybeSingle<{ state_json?: unknown }>();
  if (currentStateError) {
    return respond(500, { error: 'Could not read existing cloud state.' });
  }
  const previousState = asObject(currentStateRow?.state_json);

  let entitlementRow = await readEntitlementRow(serviceClient, authenticatedUserId);
  let isEntitled = isEntitledFromRow(entitlementRow);

  if (!isEntitled) {
    const freeLimitError = validateFreeLimits(previousState, nextState);
    if (freeLimitError) {
      let reconciledEntitlementRow: EntitlementRow | undefined;
      try {
        reconciledEntitlementRow = await reconcileEntitlementFromRevenueCat(serviceClient, authenticatedUserId);
      } catch {
        reconciledEntitlementRow = undefined;
      }

      if (reconciledEntitlementRow) {
        entitlementRow = reconciledEntitlementRow;
        isEntitled = isEntitledFromRow(entitlementRow);
      }

      if (!isEntitled) {
        return respond(403, {
          error: freeLimitError,
          errorCode: freeLimitError,
        });
      }
    }
  }

  const updatedAtISO = new Date().toISOString();
  const { error: upsertError } = await serviceClient.from('user_app_state').upsert({
    user_id: authenticatedUserId,
    state_json: nextState,
    schema_version: cloudStateSchemaVersion,
    updated_at: updatedAtISO,
  });
  if (upsertError) {
    return respond(500, { error: 'Cloud state save failed.' });
  }

  return respond(200, {
    ok: true,
    updatedAtISO,
  });
});
