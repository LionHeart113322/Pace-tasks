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
supabase secrets set ALLOW_AI_WITHOUT_ENTITLEMENT=false
supabase secrets set CORS_ORIGINS=https://your-app.example.com
supabase secrets set AI_MONTHLY_BUDGET_USD=2
supabase secrets set AI_MODEL_INPUT_USD_PER_MILLION=0.15
supabase secrets set AI_MODEL_OUTPUT_USD_PER_MILLION=0.60
supabase secrets set AI_MONTHLY_TOKEN_REASONABLE_CAP=3000000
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
# Optional hard override for monthly tokens per account.
supabase secrets set AI_MONTHLY_TOKEN_LIMIT=3000000
```

Development-only bypass:

```bash
supabase secrets set ALLOW_AI_WITHOUT_ENTITLEMENT=true
```

This keeps auth checks but skips `account_entitlements` Pro gating for `hint`/`chat`.

## 2) Deploy the function

From the repo root:

```bash
npm run supabase:functions:deploy
```

Direct CLI usage (must run from `backend/`):

```bash
cd backend
supabase functions deploy ai-assistant
```

JWT verification must remain enabled for authenticated functions.

## 3) App environment variable (optional)

`EXPO_PUBLIC_AI_FUNCTION_NAME=ai-assistant`

If omitted, the app already defaults to `ai-assistant`.

## Supported actions

- `hint`: one-line easy-start coaching hint.
- `chat`: short AI chat replies.
- `voice-command`: parse voice transcripts into add/remove task commands with confidence and confirmation text.

## Monthly AI token cap

- Usage is tracked per account in `public.ai_monthly_usage` by UTC month.
- The default cap is computed from `AI_MONTHLY_BUDGET_USD` using the model price env vars, then clamped by `AI_MONTHLY_TOKEN_REASONABLE_CAP`.
- Set `AI_MONTHLY_TOKEN_LIMIT` to force an exact monthly limit.
