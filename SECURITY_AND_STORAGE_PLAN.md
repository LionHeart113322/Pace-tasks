# Security + Storage Plan

## Scope

- Keep existing task/reminder UX untouched.
- Add secure account and cloud-state storage foundations using Supabase.
- Harden Hugging Face proxy against common AI app security failures.
- Keep cloud storage opt-in (`EXPO_PUBLIC_ENABLE_CLOUD_SYNC=false` by default).

## Implementation Phases

1. Backend hardening
- Lock down CORS with allowlist support.
- Add `helmet` and structured request IDs.
- Add global and endpoint rate limits.
- Validate and size-limit all AI/storage payloads.
- Add optional/required Supabase JWT auth for AI routes.

2. Account and state backend
- Add authenticated account endpoint (`GET /v1/me`).
- Add storage eligibility endpoint (`GET /v1/me/storage-eligibility`).
- Add cloud state read/write endpoints (`GET/PUT /v1/me/state`).
- Enforce entitlement gate (trial/paid/manual cloud-storage flag).

3. Database model and access policy
- Create `profiles`, `account_entitlements`, and `user_app_state` tables.
- Enable RLS and add owner-only policies.
- Require entitlement checks in RLS for state writes.

4. Frontend auth + storage plumbing
- Add Supabase client with secure session storage.
- Attach Supabase bearer token to AI proxy requests.
- Add cloud sync service for remote state load/save.
- Keep sync disabled by default and only run when enabled.

5. Bug and safety cleanup
- Fix malformed subtitle separator.
- Strengthen date ISO validation across app.
- Ignore root `.env` files to prevent accidental secret commits.

## Top 10 Common AI-App Security Errors and Current Status

1. API keys exposed in client bundle  
Status: Mitigated. HF key remains backend-only.

2. Missing authentication on sensitive endpoints  
Status: Mitigated. Account/state endpoints require Supabase JWT; AI can be auth-required.

3. Broken authorization / cross-user data access  
Status: Mitigated. RLS and user-scoped queries by `auth.uid()`.

4. No entitlement checks before storing paid/trial data  
Status: Mitigated. Backend + RLS enforce paid/trial/manual cloud-storage entitlement.

5. Overly permissive CORS  
Status: Mitigated. Allowlist-based CORS with production lock-down path.

6. No rate limiting / abuse controls  
Status: Mitigated. Global + AI + storage request limits added.

7. Unbounded input causing prompt abuse or DoS  
Status: Mitigated. Length, type, and payload-size validation added.

8. Sensitive error leakage to clients  
Status: Mitigated. Generic error responses with request IDs.

9. Prompt injection through untrusted history/system mixing  
Status: Partially mitigated. History is role-filtered, length-bounded, and system prompt remains fixed.

10. Secrets accidentally committed to repo  
Status: Mitigated. Root `.env` ignored and env examples provided.

## Endpoint Surface Review

Current intentional endpoints:
- `GET /health`
- `POST /hint`
- `POST /chat`
- `GET /v1/me`
- `GET /v1/me/storage-eligibility`
- `GET /v1/me/state`
- `PUT /v1/me/state`
- `GET /contract` (only when explicitly enabled)

No extra debug or wildcard data endpoints are exposed by default.
