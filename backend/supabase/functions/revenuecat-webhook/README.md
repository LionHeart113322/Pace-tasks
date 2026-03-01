# revenuecat-webhook

RevenueCat webhook handler that updates `account_entitlements` with:

- Authorization-header validation (`authorization`)
- Idempotency (`revenuecat_webhook_events.event_id` primary key)
- Out-of-order protection (`last_webhook_event_timestamp_ms`)
- Grace-aware downgrade behavior (maps deactivation events to a grace-backed `trial` state)

## Required env

- `SUPABASE_URL` (auto-injected in deployed Supabase Edge Functions)
- `SUPABASE_SERVICE_ROLE_KEY` (auto-injected in deployed Supabase Edge Functions)
- `REVENUECAT_WEBHOOK_AUTH_HEADER`
  - Set this to the exact expected header value, e.g. `Bearer your_shared_secret`.
- `ENTITLEMENT_GRACE_MS` (optional, default `1800000`)

Do not set `SUPABASE_*` via `supabase secrets set`; names starting with `SUPABASE_` are reserved by the CLI.
Use `backend/.env.supabase` (from `.env.supabase.example`) with `supabase secrets set --env-file .env.supabase`.

## Deploy

```bash
npx supabase functions deploy revenuecat-webhook --no-verify-jwt
```

## Serve locally

```bash
npx supabase functions serve revenuecat-webhook --no-verify-jwt
```
