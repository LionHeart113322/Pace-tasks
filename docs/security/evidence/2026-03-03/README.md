# Release Security Evidence (2026-03-03)

## Generated Artifacts
- AndroidManifest.release.merged.xml
- android-manifest-check.txt
- npm-audit-root.json
- npm-audit-backend.json
- eas-production-env-validation.txt
- supabase-deploy-script-validation.txt
- backend-production-env-validation.txt
- cors-wildcard-check.txt
- jwt-bypass-usage.txt

## Manual Verification Remaining
- Run live auth/CORS negative tests against deployed ai-assistant, state-sync, account-delete, and ai-report.
- Run live webhook authorization/idempotency tests against deployed revenuecat-webhook.
- Capture in-app and web account deletion flow screenshots/video with production endpoints.
- Verify store listing URLs (privacy policy, account deletion, support) from public internet.
