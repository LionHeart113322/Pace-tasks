import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import { createCorsPolicy } from '../_shared/cors.ts';

const googleSttApiKey = cleanText(Deno.env.get('GOOGLE_STT_API_KEY'));
const maxAudioBase64Length = toPositiveInt(Deno.env.get('MAX_AUDIO_BASE64_LENGTH'), 10_000_000); // ~7.5 MB decoded
const sttTimeoutMs = toPositiveInt(Deno.env.get('STT_TIMEOUT_MS'), 15_000);

const requireAuth = Deno.env.get('REQUIRE_AUTH_FOR_STT') !== 'false';
const supabaseUrl = cleanText(Deno.env.get('SUPABASE_URL'));
const supabaseAnonKey = cleanText(Deno.env.get('SUPABASE_ANON_KEY'));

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

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function verifyAuth(
  authHeader: string | null,
): Promise<{ userId: string } | null> {
  if (!requireAuth) {
    return { userId: 'anonymous' };
  }

  if (!authHeader || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return null;
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return null;
    }
    return { userId: data.user.id };
  } catch {
    return null;
  }
}

type GoogleSttConfig = {
  encoding: string;
  sampleRateHertz: number;
  languageCode: string;
};

type GoogleSttRequest = {
  config: GoogleSttConfig;
  audio: { content: string };
};

type GoogleSttAlternative = {
  transcript?: string;
  confidence?: number;
};

type GoogleSttResult = {
  alternatives?: GoogleSttAlternative[];
};

type GoogleSttResponse = {
  results?: GoogleSttResult[];
  error?: { message?: string; code?: number };
};

const VALID_ENCODINGS = new Set([
  'WEBM_OPUS',
  'LINEAR16',
  'FLAC',
  'MULAW',
  'AMR',
  'AMR_WB',
  'OGG_OPUS',
  'MP3',
]);

async function callGoogleStt(
  audioBase64: string,
  encoding: string,
  sampleRate: number,
  languageCode: string,
): Promise<string> {
  const sttUrl = `https://speech.googleapis.com/v1/speech:recognize?key=${googleSttApiKey}`;

  const requestBody: GoogleSttRequest = {
    config: {
      encoding,
      sampleRateHertz: sampleRate,
      languageCode,
    },
    audio: {
      content: audioBase64,
    },
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), sttTimeoutMs);

  try {
    const response = await fetch(sttUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const result = (await response.json()) as GoogleSttResponse;

    if (!response.ok) {
      const errorMessage = result.error?.message ?? `Google STT returned status ${response.status}`;
      throw new Error(errorMessage);
    }

    const transcript = result.results
      ?.flatMap((r) => r.alternatives ?? [])
      .map((alt) => alt.transcript ?? '')
      .filter(Boolean)
      .join(' ')
      .trim();

    return transcript ?? '';
  } finally {
    clearTimeout(timeout);
  }
}

serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin');
  const corsHeaders = corsPolicy.buildHeaders(origin);

  if (req.method === 'OPTIONS') {
    return corsPolicy.preflightResponse(origin);
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
  }

  if (!corsPolicy.isOriginAllowed(origin)) {
    return jsonResponse({ error: 'Origin not allowed.' }, 403, corsHeaders);
  }

  if (!googleSttApiKey) {
    return jsonResponse({ error: 'Speech-to-text service is not configured.' }, 503, corsHeaders);
  }

  // Auth check
  const auth = await verifyAuth(req.headers.get('authorization'));
  if (!auth) {
    return jsonResponse({ error: 'Unauthorized.' }, 401, corsHeaders);
  }

  // Parse request body
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400, corsHeaders);
  }

  const audio = typeof body.audio === 'string' ? body.audio : '';
  const encoding = typeof body.encoding === 'string' ? body.encoding.toUpperCase() : 'WEBM_OPUS';
  const sampleRate = typeof body.sampleRate === 'number' && body.sampleRate > 0 ? body.sampleRate : 48000;
  const languageCode = typeof body.languageCode === 'string' ? body.languageCode : 'en-US';

  if (!audio) {
    return jsonResponse({ error: 'Missing audio data.' }, 400, corsHeaders);
  }

  if (audio.length > maxAudioBase64Length) {
    return jsonResponse({ error: 'Audio data is too large.' }, 413, corsHeaders);
  }

  if (!VALID_ENCODINGS.has(encoding)) {
    return jsonResponse({ error: `Unsupported encoding: ${encoding}` }, 400, corsHeaders);
  }

  try {
    const transcript = await callGoogleStt(audio, encoding, sampleRate, languageCode);

    if (!transcript) {
      return jsonResponse({ transcript: '', error: 'No speech detected.' }, 200, corsHeaders);
    }

    return jsonResponse({ transcript }, 200, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Speech-to-text failed.';
    console.error('[speech-to-text] Google STT error:', message);
    return jsonResponse({ error: message }, 502, corsHeaders);
  }
});
