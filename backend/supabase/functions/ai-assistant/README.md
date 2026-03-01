# AI Edge Function Setup

This function replaces the old custom AI proxy backend.

## 1) Set Supabase secrets

```bash
cd backend
cp .env.supabase.example .env.supabase
supabase secrets set --env-file .env.supabase
```

Or set them individually:

```bash
supabase secrets set HF_API_KEY=your_hf_api_key
supabase secrets set HF_MODEL_HINT=openai/gpt-oss-120b:fireworks-ai
supabase secrets set HF_MODEL_CHAT=openai/gpt-oss-120b:fireworks-ai
supabase secrets set REQUIRE_AUTH_FOR_AI=true
supabase secrets set ALLOW_ANON_AI=false
supabase secrets set REVENUECAT_SECRET_API_KEY=your_revenuecat_secret_api_key
supabase secrets set RC_ENTITLEMENT_ID=pro
supabase secrets set ENTITLEMENT_GRACE_MS=1800000
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are reserved and auto-injected by Supabase for deployed Edge Functions. Do not set them with `supabase secrets set`.
Do not pass `backend/.env` to `--env-file`; it contains `SUPABASE_*` variables for the legacy Node server.

Optional:

```bash
supabase secrets set HF_ENDPOINT=https://router.huggingface.co/v1/chat/completions
supabase secrets set HF_TIMEOUT_MS=12000
```

## 2) Deploy the function

From the repo root:

```bash
npm run supabase:functions:deploy
```

Direct CLI usage (must run from `backend/`):

```bash
cd backend
supabase functions deploy ai-assistant --no-verify-jwt
```

The function does its own bearer-token checks when `REQUIRE_AUTH_FOR_AI=true`.

## 3) App environment variable (optional)

`EXPO_PUBLIC_AI_FUNCTION_NAME=ai-assistant`

If omitted, the app already defaults to `ai-assistant`.

## Supported actions

- `hint`: one-line easy-start coaching hint.
- `chat`: short AI chat replies.
- `voice-command`: parse voice transcripts into add/remove task commands with confidence and confirmation text.
