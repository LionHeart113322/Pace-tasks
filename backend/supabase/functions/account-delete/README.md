# account-delete

Authenticated account deletion endpoint.

- Method: `POST`
- Auth: bearer token required
- Action: hard-deletes the authenticated Supabase user via admin API

Expected response:

```json
{ "ok": true, "requestId": "..." }
```
