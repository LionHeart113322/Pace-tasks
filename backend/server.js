import crypto from 'node:crypto';

import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const port = toPositiveInt(process.env.PORT, 8787);

const hfApiKey = cleanText(process.env.HF_API_KEY);
const hintModel = cleanText(process.env.HF_MODEL_HINT) || 'openai/gpt-oss-120b:fireworks-ai';
const chatModel = cleanText(process.env.HF_MODEL_CHAT) || hintModel;
const hfEndpoint =
  cleanText(process.env.HF_ENDPOINT) || 'https://router.huggingface.co/v1/chat/completions';
const hfTimeoutMs = toPositiveInt(process.env.HF_TIMEOUT_MS, 12_000);

const maxJsonBodyBytes = toPositiveInt(process.env.MAX_JSON_BODY_BYTES, 1_000_000);
const maxTaskTitleLength = toPositiveInt(process.env.MAX_TASK_TITLE_LENGTH, 140);
const maxMessageLength = toPositiveInt(process.env.MAX_MESSAGE_LENGTH, 1_200);
const maxHistoryItems = toPositiveInt(process.env.MAX_HISTORY_ITEMS, 12);
const maxHistoryMessageLength = toPositiveInt(process.env.MAX_HISTORY_MESSAGE_LENGTH, 700);
const maxStoredStateBytes = toPositiveInt(process.env.MAX_STORED_STATE_BYTES, 512_000);
const maxHintWords = toPositiveInt(process.env.MAX_HINT_WORDS, 14);
const maxChatWords = toPositiveInt(process.env.MAX_CHAT_WORDS, 60);
const maxSummaryWords = toPositiveInt(process.env.MAX_SUMMARY_WORDS, 70);

const requireAuthForAi = process.env.REQUIRE_AUTH_FOR_AI !== 'false';
const allowAnonymousAi = process.env.ALLOW_ANON_AI === 'true';
const allowStorageWithoutEntitlement = process.env.ALLOW_STORAGE_WITHOUT_ENTITLEMENT === 'true';
const exposeContract = process.env.EXPOSE_CONTRACT === 'true';

const supabaseUrl = cleanText(process.env.SUPABASE_URL);
const supabaseServiceRoleKey = cleanText(process.env.SUPABASE_SERVICE_ROLE_KEY);
const supabase =
  supabaseUrl && supabaseServiceRoleKey
    ? createClient(supabaseUrl, supabaseServiceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      })
    : null;

const allowedOrigins = parseCsv(process.env.CORS_ORIGINS);

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.length === 0 && !isProduction) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error('Origin not allowed by CORS policy.'));
    },
    methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  })
);
app.use(express.json({ limit: maxJsonBodyBytes }));

const globalRateLimit = rateLimit({
  windowMs: toPositiveInt(process.env.GLOBAL_RATE_WINDOW_MS, 60_000),
  max: toPositiveInt(process.env.GLOBAL_RATE_MAX, 120),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Too many requests.',
  },
});

const aiRateLimit = rateLimit({
  windowMs: toPositiveInt(process.env.AI_RATE_WINDOW_MS, 60_000),
  max: toPositiveInt(process.env.AI_RATE_MAX, 45),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Too many AI requests.',
  },
});

const storageRateLimit = rateLimit({
  windowMs: toPositiveInt(process.env.STORAGE_RATE_WINDOW_MS, 60_000),
  max: toPositiveInt(process.env.STORAGE_RATE_MAX, 60),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Too many storage requests.',
  },
});

app.use(globalRateLimit);
app.use((request, response, next) => {
  const requestId = crypto.randomUUID();
  response.locals.requestId = requestId;
  response.setHeader('x-request-id', requestId);
  next();
});

function parseCsv(value) {
  if (typeof value !== 'string') {
    return [];
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function toPositiveInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function truncateText(value, maxLength) {
  return cleanText(value).replace(/\s+/g, ' ').slice(0, maxLength);
}

function isDateISO(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const candidate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(candidate.getTime())) {
    return false;
  }
  return candidate.toISOString().slice(0, 10) === value;
}

function parseTaskType(value) {
  const taskType = cleanText(value);
  if (taskType === 'daily' || taskType === 'one-time') {
    return taskType;
  }
  return undefined;
}

function parseChatMode(value) {
  const raw = cleanText(value).toLowerCase();
  if (raw === 'general' || raw === 'summary') {
    return raw;
  }
  return 'task';
}

function parseOptionalTaskDateISO(value) {
  const raw = cleanText(value);
  if (!raw) {
    return undefined;
  }
  return isDateISO(raw) ? raw : null;
}

function fallbackHint(taskTitle) {
  const title = cleanText(taskTitle);
  if (title.length > 0 && title.length <= 48) {
    return `Open "${title}" and do one 30-second setup move now.`;
  }
  return 'Put what you need on the table and do 30 seconds.';
}

function fallbackReply(taskTitle, message, mode) {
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

function firstSentenceOnly(value) {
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

function truncateWords(value, maxWords) {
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

function firstSentences(value, maxSentences) {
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

function isSummaryRequest(value) {
  const text = cleanText(value).toLowerCase();
  if (!text) {
    return false;
  }
  return /\b(summary|summarize|recap|review|how did i do|how am i doing)\b/.test(text);
}

function hintSystemPrompt() {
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

function taskChatSystemPrompt() {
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

function generalChatSystemPrompt() {
  return [
    'You are Pace, a concise general assistant for a productivity app.',
    'Answer the user request directly and accurately.',
    'Use clear plain language in 1-4 short sentences.',
    'Do not force task-coaching templates unless user explicitly asks.',
    'If the request is ambiguous, ask one short clarifying question.',
  ].join('\n');
}

function summaryChatSystemPrompt() {
  return [
    'You are Pace, a concise progress summarizer for a reminder app.',
    'Use the provided context only; do not invent facts.',
    'Write 2-4 short sentences with concrete wording.',
    'Mention wins, friction, and one practical next focus.',
    'Do not use fixed template prefixes like "Reality:" or "Do now:".',
  ].join('\n');
}

async function callHfChatCompletion(payload) {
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
      throw new Error(`Hugging Face request failed with status ${response.status}.`);
    }

    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function getBearerToken(request) {
  const raw = request.headers.authorization;
  if (typeof raw !== 'string') {
    return null;
  }

  const [scheme, token] = raw.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

async function getSupabaseUserFromToken(token) {
  if (!supabase) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for auth.');
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }
  return data.user;
}

function asyncRoute(handler) {
  return (request, response, next) => {
    void Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function authError(response, message = 'Unauthorized.') {
  response.status(401).json({ error: message });
}

const requireAuth = asyncRoute(async (request, response, next) => {
  const token = getBearerToken(request);
  if (!token) {
    authError(response, 'Missing bearer token.');
    return;
  }

  const user = await getSupabaseUserFromToken(token);
  if (!user) {
    authError(response, 'Invalid or expired token.');
    return;
  }

  request.authUser = user;
  next();
});

const maybeRequireAiAuth = asyncRoute(async (request, response, next) => {
  const token = getBearerToken(request);

  if (!token) {
    if (requireAuthForAi && !allowAnonymousAi) {
      authError(response, 'Missing bearer token.');
      return;
    }
    next();
    return;
  }

  const user = await getSupabaseUserFromToken(token);
  if (!user) {
    if (requireAuthForAi && !allowAnonymousAi) {
      authError(response, 'Invalid or expired token.');
      return;
    }
    next();
    return;
  }

  request.authUser = user;
  next();
});

function assertStoragePayload(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return { ok: false, message: 'state must be a JSON object.' };
  }

  let bytes = 0;
  try {
    bytes = Buffer.byteLength(JSON.stringify(state), 'utf8');
  } catch {
    return { ok: false, message: 'state must be serializable JSON.' };
  }

  if (bytes > maxStoredStateBytes) {
    return { ok: false, message: `state is too large (max ${maxStoredStateBytes} bytes).` };
  }

  return { ok: true };
}

async function isStorageAllowedForUser(userId) {
  if (allowStorageWithoutEntitlement) {
    return { allowed: true, reason: 'dev-bypass' };
  }

  if (!supabase) {
    return { allowed: false, reason: 'supabase-not-configured' };
  }

  const { data, error } = await supabase
    .from('account_entitlements')
    .select('plan_status, allow_cloud_storage, trial_ends_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return { allowed: false, reason: 'entitlement-read-failed' };
  }

  if (!data) {
    return { allowed: false, reason: 'missing-entitlement' };
  }

  if (data.allow_cloud_storage === true) {
    return { allowed: true, reason: 'cloud-storage-enabled' };
  }

  const planStatus = cleanText(data.plan_status).toLowerCase();
  if (planStatus === 'paid') {
    return { allowed: true, reason: 'paid' };
  }

  if (planStatus === 'trial') {
    if (!data.trial_ends_at) {
      return { allowed: true, reason: 'trial' };
    }
    const trialEndsAt = new Date(data.trial_ends_at);
    if (!Number.isNaN(trialEndsAt.getTime()) && trialEndsAt.getTime() >= Date.now()) {
      return { allowed: true, reason: 'trial' };
    }
  }

  return { allowed: false, reason: 'not-entitled' };
}

async function ensureUserProfile(user) {
  if (!supabase) {
    return;
  }

  await supabase.from('profiles').upsert(
    {
      id: user.id,
      email: user.email ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
}

app.get('/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'ai-proxy',
    authConfigured: Boolean(supabase),
  });
});

if (exposeContract) {
  app.get('/contract', (_request, response) => {
    response.json({
      endpoints: {
        hint: {
          method: 'POST',
          path: '/hint',
          auth: requireAuthForAi ? 'required' : 'optional',
        },
        chat: {
          method: 'POST',
          path: '/chat',
          auth: requireAuthForAi ? 'required' : 'optional',
        },
        me: {
          method: 'GET',
          path: '/v1/me',
          auth: 'required',
        },
        storageEligibility: {
          method: 'GET',
          path: '/v1/me/storage-eligibility',
          auth: 'required',
        },
        getState: {
          method: 'GET',
          path: '/v1/me/state',
          auth: 'required',
        },
        putState: {
          method: 'PUT',
          path: '/v1/me/state',
          auth: 'required',
        },
      },
    });
  });
}

app.post(
  '/hint',
  maybeRequireAiAuth,
  aiRateLimit,
  asyncRoute(async (request, response) => {
    const taskTitle = truncateText(request.body?.taskTitle, maxTaskTitleLength);
    const taskType = parseTaskType(request.body?.taskType);
    const taskDateISO = parseOptionalTaskDateISO(request.body?.taskDateISO);

    if (!taskTitle) {
      response.status(400).json({ error: 'taskTitle is required.' });
      return;
    }

    if (request.body?.taskDateISO && !taskDateISO) {
      response.status(400).json({ error: 'taskDateISO must be a valid YYYY-MM-DD date.' });
      return;
    }

    try {
      const completion = await callHfChatCompletion({
        model: hintModel,
        temperature: 0.1,
        max_tokens: 120,
        messages: [
          {
            role: 'system',
            content: hintSystemPrompt(),
          },
          {
            role: 'user',
            content: JSON.stringify({
              taskTitle,
              taskType,
              taskDateISO: taskDateISO ?? undefined,
            }),
          },
        ],
      });

      const rawContent = completion?.choices?.[0]?.message?.content ?? '';
      const hint = truncateWords(firstSentenceOnly(rawContent), maxHintWords) || fallbackHint(taskTitle);

      response.json({
        hint,
        model: hintModel,
      });
    } catch {
      response.json({
        hint: fallbackHint(taskTitle),
        model: 'fallback',
      });
    }
  })
);

app.post(
  '/chat',
  maybeRequireAiAuth,
  aiRateLimit,
  asyncRoute(async (request, response) => {
    const taskTitle = truncateText(request.body?.taskTitle, maxTaskTitleLength);
    const message = truncateText(request.body?.message, maxMessageLength);
    const taskType = parseTaskType(request.body?.taskType);
    const taskDateISO = parseOptionalTaskDateISO(request.body?.taskDateISO);
    const chatMode = parseChatMode(request.body?.mode);
    const history = Array.isArray(request.body?.history) ? request.body.history : [];

    if (!taskTitle) {
      response.status(400).json({ error: 'taskTitle is required.' });
      return;
    }
    if (!message) {
      response.status(400).json({ error: 'message is required.' });
      return;
    }
    if (request.body?.taskDateISO && !taskDateISO) {
      response.status(400).json({ error: 'taskDateISO must be a valid YYYY-MM-DD date.' });
      return;
    }

    const compactHistory = history
      .filter(
        (item) =>
          item &&
          (item.role === 'user' || item.role === 'assistant') &&
          truncateText(item.content, maxHistoryMessageLength)
      )
      .slice(-maxHistoryItems)
      .map((item) => ({
        role: item.role,
        content: truncateText(item.content, maxHistoryMessageLength),
      }));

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

      const messages = [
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
        messages,
      });

      const rawContent = completion?.choices?.[0]?.message?.content ?? '';
      const summaryWordCap = Math.max(maxSummaryWords, 100);
      const generalWordCap = Math.max(maxChatWords, 120);
      const sentenceLimit = chatMode === 'summary' ? 4 : enforceTaskSummaryFormat ? 2 : chatMode === 'general' ? 4 : 3;
      const wordCap = chatMode === 'summary' ? summaryWordCap : chatMode === 'general' ? generalWordCap : maxChatWords;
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
      reply = truncateText(reply, 1_200) || fallbackReply(taskTitle, message, chatMode);

      response.json({
        reply,
        model: chatModel,
      });
    } catch {
      response.json({
        reply: fallbackReply(taskTitle, message, chatMode),
        model: 'fallback',
      });
    }
  })
);

app.get(
  '/v1/me',
  requireAuth,
  storageRateLimit,
  asyncRoute(async (request, response) => {
    await ensureUserProfile(request.authUser);
    response.json({
      user: {
        id: request.authUser.id,
        email: request.authUser.email ?? null,
      },
    });
  })
);

app.get(
  '/v1/me/storage-eligibility',
  requireAuth,
  storageRateLimit,
  asyncRoute(async (request, response) => {
    const eligibility = await isStorageAllowedForUser(request.authUser.id);
    response.json({
      allowed: eligibility.allowed,
      reason: eligibility.reason,
    });
  })
);

app.get(
  '/v1/me/state',
  requireAuth,
  storageRateLimit,
  asyncRoute(async (request, response) => {
    if (!supabase) {
      response.status(500).json({ error: 'Supabase is not configured on backend.' });
      return;
    }

    const eligibility = await isStorageAllowedForUser(request.authUser.id);
    if (!eligibility.allowed) {
      response.status(403).json({
        error: 'Cloud storage is not enabled for this account.',
      });
      return;
    }

    const { data, error } = await supabase
      .from('user_app_state')
      .select('state_json, schema_version, updated_at')
      .eq('user_id', request.authUser.id)
      .maybeSingle();

    if (error) {
      throw new Error('Could not fetch user state.');
    }

    response.json({
      state: data?.state_json ?? null,
      schemaVersion: data?.schema_version ?? 1,
      updatedAtISO: data?.updated_at ?? null,
    });
  })
);

app.put(
  '/v1/me/state',
  requireAuth,
  storageRateLimit,
  asyncRoute(async (request, response) => {
    if (!supabase) {
      response.status(500).json({ error: 'Supabase is not configured on backend.' });
      return;
    }

    const eligibility = await isStorageAllowedForUser(request.authUser.id);
    if (!eligibility.allowed) {
      response.status(403).json({
        error: 'Cloud storage is not enabled for this account.',
      });
      return;
    }

    const state = request.body?.state;
    const schemaVersion = toPositiveInt(request.body?.schemaVersion, 1);
    const validation = assertStoragePayload(state);
    if (!validation.ok) {
      response.status(400).json({ error: validation.message });
      return;
    }

    await ensureUserProfile(request.authUser);
    const updatedAtISO = new Date().toISOString();

    const { error } = await supabase.from('user_app_state').upsert(
      {
        user_id: request.authUser.id,
        state_json: state,
        schema_version: schemaVersion,
        updated_at: updatedAtISO,
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      throw new Error('Could not save user state.');
    }

    response.json({
      ok: true,
      updatedAtISO,
    });
  })
);

app.use((_request, response) => {
  response.status(404).json({ error: 'Not found.' });
});

app.use((error, _request, response, _next) => {
  const requestId = response.locals.requestId;
  process.stderr.write(`[${requestId}] ${error?.message ?? 'Unhandled error'}\n`);
  response.status(500).json({
    error: 'Internal server error.',
    requestId,
  });
});

app.listen(port, () => {
  process.stdout.write(`AI proxy listening on http://localhost:${port}\n`);
});
