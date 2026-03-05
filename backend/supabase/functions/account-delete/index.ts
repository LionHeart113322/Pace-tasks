import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

const corsPolicy = createCorsPolicy({
  allowedOriginsEnv: cleanText(Deno.env.get('CORS_ORIGINS')),
  allowedMethods: ['POST', 'OPTIONS'],
});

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

  const requestId = crypto.randomUUID();
  const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
  const supabaseAnonKey = cleanText(Deno.env.get('SUPABASE_ANON_KEY'));
  const supabaseServiceRoleKey = cleanText(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
    console.error('[account-delete] missing-config', { requestId });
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
    console.error('[account-delete] auth-failed', {
      requestId,
      errorClass: userError?.name ?? 'auth_error',
    });
    return respond(401, {
      error: 'Could not verify user session.',
      requestId,
    });
  }

  const serviceClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { error: deleteError } = await serviceClient.auth.admin.deleteUser(userId);
  if (deleteError) {
    console.error('[account-delete] delete-failed', {
      requestId,
      userId,
      errorClass: deleteError.name ?? 'delete_error',
    });
    return respond(500, {
      error: 'Could not delete account.',
      requestId,
    });
  }

  return respond(200, {
    ok: true,
    requestId,
  });
});
