import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

type JsonRecord = Record<string, unknown>;

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const corsPolicy = createCorsPolicy({
  allowedOriginsEnv: cleanText(Deno.env.get('CORS_ORIGINS')),
  allowedMethods: ['POST', 'OPTIONS'],
});

function truncateText(value: unknown, maxLength: number): string | undefined {
  const normalized = cleanText(value);
  if (!normalized) {
    return undefined;
  }
  return normalized.slice(0, maxLength);
}

function getBearerToken(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const [scheme, token] = value.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  const normalized = token.trim();
  return normalized.length > 0 ? normalized : null;
}

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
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

function parseJsonRecord(value: unknown): JsonRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as JsonRecord;
}

function getClientIp(request: Request): string | undefined {
  const forwardedFor = cleanText(request.headers.get('x-forwarded-for'));
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim();
  }
  const realIp = cleanText(request.headers.get('x-real-ip'));
  return realIp || undefined;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function maybeSendAlertEmail(input: {
  requestId: string;
  reportId: string;
  userId: string;
  reason: string;
  assistantMessage: string;
  userMessageContext?: string;
  platform?: string;
  appVersion?: string;
}): Promise<void> {
  const resendApiKey = cleanText(Deno.env.get('RESEND_API_KEY'));
  const toEmail = cleanText(Deno.env.get('REPORT_ALERT_EMAIL_TO'));
  if (!resendApiKey || !toEmail) {
    return;
  }

  const fromEmail =
    cleanText(Deno.env.get('REPORT_ALERT_EMAIL_FROM')) || 'Pace Reports <reports@pace.local>';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject: `[AI Report] ${input.reason} (${input.platform ?? 'unknown'})`,
      text: [
        `requestId: ${input.requestId}`,
        `reportId: ${input.reportId}`,
        `userId: ${input.userId}`,
        `reason: ${input.reason}`,
        `platform: ${input.platform ?? 'unknown'}`,
        `appVersion: ${input.appVersion ?? 'unknown'}`,
        '',
        'assistantMessage:',
        input.assistantMessage,
        '',
        'userMessageContext:',
        input.userMessageContext ?? '(none)',
      ].join('\n'),
    }),
  });

  if (!response.ok) {
    console.error('[ai-report] alert-email-failed', {
      requestId: input.requestId,
      status: response.status,
    });
  }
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

  const requestId = crypto.randomUUID();
  const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
  const supabaseAnonKey = cleanText(Deno.env.get('SUPABASE_ANON_KEY'));
  const supabaseServiceRoleKey = cleanText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
    console.error('[ai-report] missing-config', { requestId });
    return respond(500, {
      error: 'Supabase configuration is missing.',
      requestId,
    });
  }

  const accessToken = getBearerToken(request.headers.get('authorization'));
  if (!accessToken) {
    return respond(401, {
      error: 'Missing bearer token.',
      requestId,
    });
  }

  let body: JsonRecord;
  try {
    const parsed = parseJsonRecord(await request.json());
    if (!parsed) {
      return respond(400, {
        error: 'Request body must be a JSON object.',
        requestId,
      });
    }
    body = parsed;
  } catch {
    return respond(400, {
      error: 'Request body must be valid JSON.',
      requestId,
    });
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const userId = cleanText(userData.user?.id);
  if (userError || !userId) {
    console.error('[ai-report] auth-failed', {
      requestId,
      errorClass: userError?.name ?? 'auth_error',
    });
    return respond(401, {
      error: 'Could not verify user session.',
      requestId,
    });
  }

  const reason = truncateText(body.reason, 64);
  const assistantMessage = truncateText(body.assistantMessage, 2000);
  const userMessageContext = truncateText(body.userMessageContext, 1200);
  const conversationId = truncateText(body.conversationId, 120);
  const messageId = truncateText(body.messageId, 120);
  const screen = truncateText(body.screen, 80);
  const appVersion = truncateText(body.appVersion, 40);
  const platform = truncateText(body.platform, 24);

  if (!reason || !assistantMessage) {
    return respond(400, {
      error: 'reason and assistantMessage are required.',
      requestId,
    });
  }

  const rateWindowMs = 5 * 60 * 1000;
  const userLimit = toPositiveInt(Deno.env.get('REPORT_RATE_LIMIT_USER_PER_5M'), 8);
  const ipLimit = toPositiveInt(Deno.env.get('REPORT_RATE_LIMIT_IP_PER_5M'), 20);
  const now = Date.now();
  const sinceIso = new Date(now - rateWindowMs).toISOString();

  const ipAddress = getClientIp(request);
  const ipSalt = cleanText(Deno.env.get('REPORT_IP_HASH_SALT'));
  const reporterIpHash = ipAddress ? await sha256Hex(`${ipSalt}|${ipAddress}`) : undefined;

  const serviceClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { count: recentUserCount, error: recentUserCountError } = await serviceClient
    .from('ai_content_reports')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', sinceIso);

  if (recentUserCountError) {
    console.error('[ai-report] user-rate-query-failed', {
      requestId,
      userId,
      errorClass: recentUserCountError.name ?? 'query_error',
    });
    return respond(500, {
      error: 'Could not validate report rate limits.',
      requestId,
    });
  }

  if ((recentUserCount ?? 0) >= userLimit) {
    return respond(429, {
      error: 'Too many reports submitted recently. Please try again later.',
      requestId,
    });
  }

  if (reporterIpHash) {
    const { count: recentIpCount, error: recentIpCountError } = await serviceClient
      .from('ai_content_reports')
      .select('id', { count: 'exact', head: true })
      .eq('reporter_ip_hash', reporterIpHash)
      .gte('created_at', sinceIso);

    if (recentIpCountError) {
      console.error('[ai-report] ip-rate-query-failed', {
        requestId,
        errorClass: recentIpCountError.name ?? 'query_error',
      });
      return respond(500, {
        error: 'Could not validate report rate limits.',
        requestId,
      });
    }

    if ((recentIpCount ?? 0) >= ipLimit) {
      return respond(429, {
        error: 'Too many reports from this network recently. Please try again later.',
        requestId,
      });
    }
  }

  const { data: inserted, error: insertError } = await serviceClient
    .from('ai_content_reports')
    .insert({
      user_id: userId,
      reason,
      assistant_message: assistantMessage,
      user_message_context: userMessageContext ?? null,
      conversation_id: conversationId ?? null,
      message_id: messageId ?? null,
      screen: screen ?? null,
      app_version: appVersion ?? null,
      platform: platform ?? null,
      reporter_ip_hash: reporterIpHash ?? null,
      request_id: requestId,
    })
    .select('id')
    .single<{ id: string }>();

  if (insertError || !inserted?.id) {
    console.error('[ai-report] insert-failed', {
      requestId,
      userId,
      errorClass: insertError?.name ?? 'insert_error',
    });
    return respond(500, {
      error: 'Could not submit report.',
      requestId,
    });
  }

  await maybeSendAlertEmail({
    requestId,
    reportId: inserted.id,
    userId,
    reason,
    assistantMessage,
    userMessageContext,
    platform,
    appVersion,
  });

  return respond(200, {
    ok: true,
    reportId: inserted.id,
    requestId,
  });
});
