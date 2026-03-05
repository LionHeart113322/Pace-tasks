import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

const entitlementGraceMs = toPositiveInt(Deno.env.get('ENTITLEMENT_GRACE_MS'), 30 * 60 * 1000);

type RevenueCatEvent = {
  id?: unknown;
  type?: unknown;
  app_user_id?: unknown;
  period_type?: unknown;
  product_id?: unknown;
  event_timestamp_ms?: unknown;
  expiration_at_ms?: unknown;
  expiration_at?: unknown;
};

type RevenueCatWebhookPayload = {
  event?: RevenueCatEvent;
};

type EntitlementUpdate = {
  planStatus: 'none' | 'trial' | 'paid';
  productId?: string;
  trialEndsAtISO?: string;
};

type ExistingEntitlementRow = {
  allow_cloud_storage?: unknown;
  last_webhook_event_id?: unknown;
  last_webhook_event_timestamp_ms?: unknown;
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

function toPositiveInt64(value: unknown): number | undefined {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.floor(parsed);
}

function toISOStringFromRevenueCatValue(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      return new Date(numeric).toISOString();
    }

    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  return undefined;
}

function isUUID(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function mapRevenueCatEventToEntitlement(event: RevenueCatEvent): EntitlementUpdate | null {
  const eventType = cleanText(event.type).toUpperCase();
  const periodType = cleanText(event.period_type).toUpperCase();
  const productId = cleanText(event.product_id);
  const trialEndsAtISO =
    toISOStringFromRevenueCatValue(event.expiration_at_ms) ??
    toISOStringFromRevenueCatValue(event.expiration_at);

  const activatesPaid = new Set([
    'INITIAL_PURCHASE',
    'RENEWAL',
    'PRODUCT_CHANGE',
    'UNCANCELLATION',
    'NON_RENEWING_PURCHASE',
    'SUBSCRIPTION_EXTENDED',
    'TEMPORARY_ENTITLEMENT_GRANT',
  ]);

  const deactivates = new Set(['EXPIRATION', 'BILLING_ISSUE', 'SUBSCRIPTION_PAUSED']);

  // Cancellation does not end access immediately; keep current entitlement until expiration.
  if (eventType === 'CANCELLATION') {
    return null;
  }

  if (activatesPaid.has(eventType)) {
    if (periodType === 'TRIAL') {
      return {
        planStatus: 'trial',
        productId: productId || undefined,
        trialEndsAtISO,
      };
    }
    return {
      planStatus: 'paid',
      productId: productId || undefined,
      trialEndsAtISO: undefined,
    };
  }

  if (deactivates.has(eventType)) {
    // Apply grace by marking trial ended now; entitlement checks add configured grace window.
    return {
      planStatus: 'trial',
      productId: productId || undefined,
      trialEndsAtISO: new Date().toISOString(),
    };
  }

  return null;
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

serve(async (request: Request) => {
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
    return respond(405, {
      error: 'Method not allowed.',
    });
  }

  const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
  const supabaseServiceRoleKey = cleanText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return respond(500, {
      error: 'Supabase service credentials are not configured.',
    });
  }

  const expectedAuthorizationHeader = cleanText(Deno.env.get('REVENUECAT_WEBHOOK_AUTH_HEADER'));
  if (!expectedAuthorizationHeader) {
    return respond(500, {
      error: 'REVENUECAT_WEBHOOK_AUTH_HEADER is not configured.',
    });
  }

  const receivedAuthorizationHeader = cleanText(request.headers.get('authorization'));
  if (receivedAuthorizationHeader !== expectedAuthorizationHeader) {
    return respond(401, {
      error: 'Invalid webhook authorization header.',
    });
  }

  let payload: RevenueCatWebhookPayload;
  try {
    payload = (await request.json()) as RevenueCatWebhookPayload;
  } catch {
    return respond(400, {
      error: 'Request body must be valid JSON.',
    });
  }

  const event = payload.event ?? {};
  const eventId = cleanText(event.id);
  if (!eventId) {
    return respond(400, {
      error: 'Webhook event id is required.',
    });
  }

  const eventTimestampMs = toPositiveInt64(event.event_timestamp_ms);
  if (!eventTimestampMs) {
    return respond(400, {
      error: 'Webhook event timestamp is required.',
    });
  }

  const appUserId = cleanText(event.app_user_id);
  if (!appUserId) {
    return respond(202, {
      ok: true,
      ignored: true,
      reason: 'missing-app-user-id',
    });
  }

  if (!isUUID(appUserId)) {
    return respond(202, {
      ok: true,
      ignored: true,
      reason: 'app-user-id-is-not-supabase-uuid',
    });
  }

  const mapped = mapRevenueCatEventToEntitlement(event);
  if (!mapped) {
    return respond(202, {
      ok: true,
      ignored: true,
      reason: 'event-type-not-mapped',
    });
  }

  const client = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: existing, error: existingError } = await client
    .from('account_entitlements')
    .select('allow_cloud_storage, last_webhook_event_id, last_webhook_event_timestamp_ms')
    .eq('user_id', appUserId)
    .maybeSingle<ExistingEntitlementRow>();

  if (existingError) {
    return respond(500, {
      error: 'Could not read existing entitlement row.',
    });
  }

  const lastWebhookEventId = cleanText(existing?.last_webhook_event_id);
  const lastWebhookEventTimestampMs = toPositiveInt64(existing?.last_webhook_event_timestamp_ms) ?? 0;

  if (eventTimestampMs < lastWebhookEventTimestampMs) {
    return respond(202, {
      ok: true,
      ignored: true,
      reason: 'stale-event',
      eventId,
      eventTimestampMs,
    });
  }

  if (eventTimestampMs === lastWebhookEventTimestampMs && eventId === lastWebhookEventId) {
    return respond(200, {
      ok: true,
      duplicate: true,
      reason: 'event-already-applied',
      eventId,
    });
  }

  const { error: eventInsertError } = await client.from('revenuecat_webhook_events').insert({
    event_id: eventId,
    user_id: appUserId,
    event_type: cleanText(event.type).toUpperCase() || 'UNKNOWN',
    event_timestamp_ms: eventTimestampMs,
    payload: payload,
  });

  const eventInsertErrorCode = cleanText((eventInsertError as { code?: unknown } | null)?.code);
  if (eventInsertErrorCode === '23505') {
    return respond(200, {
      ok: true,
      duplicate: true,
      reason: 'event-idempotent',
      eventId,
    });
  }

  if (eventInsertError) {
    return respond(500, {
      error: 'Could not persist webhook event.',
    });
  }

  const normalizedTrialEndsAtISO =
    mapped.planStatus === 'trial'
      ? mapped.trialEndsAtISO
        ? new Date(mapped.trialEndsAtISO).toISOString()
        : new Date().toISOString()
      : null;

  const { error: upsertError } = await client.from('account_entitlements').upsert({
    user_id: appUserId,
    plan_status: mapped.planStatus,
    trial_ends_at: normalizedTrialEndsAtISO,
    allow_cloud_storage: existing?.allow_cloud_storage === true,
    last_webhook_event_id: eventId,
    last_webhook_event_timestamp_ms: eventTimestampMs,
  });

  if (upsertError) {
    return respond(500, {
      error: 'Could not update account entitlements.',
    });
  }

  return respond(200, {
    ok: true,
    userId: appUserId,
    planStatus: mapped.planStatus,
    productId: mapped.productId,
    trialEndsAtISO: normalizedTrialEndsAtISO,
    graceWindowMs: entitlementGraceMs,
    eventId,
    eventTimestampMs,
  });
});
