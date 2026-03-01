# Secure AI + Storage Proxy (Legacy Option)

Prefer Supabase Edge Function for AI:

- `backend/supabase/functions/ai-assistant/index.ts`
- `backend/supabase/functions/ai-assistant/README.md`
- `backend/supabase/functions/state-sync/index.ts`
- `backend/supabase/functions/revenuecat-webhook/index.ts` (billing entitlement sync with auth/idempotency/out-of-order protection)
- `backend/supabase/functions/account-delete/index.ts` (authenticated hard delete for account removal)
- `backend/supabase/functions/ai-report/index.ts` (authenticated in-app AI response reporting)

This Express server is now optional and legacy. It can still proxy Hugging Face requests, but the app can run cloud sync directly via Supabase and AI through Edge Functions.

## Endpoints

- `GET /health`
- `POST /hint`
- `POST /chat`
- `GET /v1/me`
- `GET /v1/me/storage-eligibility`
- `GET /v1/me/state`
- `PUT /v1/me/state`
- `GET /contract` (only when `EXPOSE_CONTRACT=true`)

## Security controls included

- `helmet` response hardening
- CORS allowlist (`CORS_ORIGINS`)
- Global + endpoint rate limiting
- Input validation and payload-size checks
- Supabase JWT validation on protected routes
- Request IDs for error tracing without leaking secrets

## Setup

1. Install dependencies:

```bash
cd backend
npm install
```

2. Create env file:

```bash
cp .env.example .env
```

3. Configure `.env`:

- `HF_API_KEY` (required for AI routes)
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (required for account/storage routes)
- `CORS_ORIGINS` (required in production)
- `REQUIRE_AUTH_FOR_AI=true` (recommended)

4. Start server:

```bash
npm run dev
```

5. If you still want this legacy proxy path, point app env to your deployed backend:

```bash
EXPO_PUBLIC_AI_PROXY_URL=https://api.your-domain.com
```

For local-only development, you can still use:

```bash
EXPO_PUBLIC_AI_PROXY_URL=http://localhost:8787
```

## Edge Function Secrets

Use a dedicated secrets file for Supabase Edge Functions:

```bash
cp .env.supabase.example .env.supabase
npm run supabase:secrets:set
```

Do not use `backend/.env` with `supabase secrets set --env-file`; it includes reserved `SUPABASE_*` keys that the CLI will skip.

Deploy new compliance functions:

```bash
npm run supabase:functions:deploy:account-delete
npm run supabase:functions:deploy:ai-report
```

## Supabase schema

Run `backend/supabase/schema.sql` in your Supabase SQL editor.

This creates:

- `profiles`
- `account_entitlements`
- `user_app_state`
- `ai_content_reports`
- strict row-level security policies

Cloud backup is free for authenticated users. Cloud state writes should go through `state-sync` for server-side free-limit enforcement.
