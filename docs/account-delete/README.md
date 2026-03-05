# Account Deletion Page

This page is intended for GitHub Pages publishing at:

`https://<your-github-pages-domain>/account-delete/`

Before publishing:

1. Edit `index.html`.
2. Replace:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. Ensure Supabase email OTP sign-in is enabled.
4. Deploy `account-delete` Edge Function.
5. Verify `CORS_ORIGINS` for the edge function includes your public page origin.
6. Verify `REQUIRE_AUTH_FOR_AI=true`, `ALLOW_ANON_AI=false`, and `ALLOW_AI_WITHOUT_ENTITLEMENT=false` in production secrets.
7. Confirm the final public URL is listed in:
   - Google Play account deletion declaration
   - App support/review notes

Play Console account deletion declaration should point to this URL.

## Verification Checklist

- Public deletion page loads without authentication.
- OTP send + verify succeeds for existing accounts.
- Delete action fails without a verified authenticated session.
- Delete action succeeds after OTP verification.
- Deleted user cannot sign in afterward.
