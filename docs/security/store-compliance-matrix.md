# Store Security Compliance Matrix (Apple + Google)

Last updated: March 3, 2026  
Scope: `checkin-mvp` mobile app + Supabase Edge Functions production path.

| Platform | Requirement Summary | Repo Evidence | Status | Required Fix / Action | Verification | Submission Artifact |
|---|---|---|---|---|---|---|
| Apple + Google | Transport security for API traffic | `src/services/aiClient.ts`, `src/services/cloudSync.ts`, `src/services/aiReport.ts` (HTTPS endpoints) | Pass | Keep HTTPS-only endpoints in production | Static code review; runtime API smoke test | App review notes |
| Apple + Google | Least privilege permissions | `app.json`, `android/app/src/main/AndroidManifest.xml` | Pass | Keep only microphone + notifications permissions for release | `npm run security:check:android-manifest` | Play Data Safety + App Store privacy responses |
| Google Play | No dangerous/irrelevant Android permissions (`SYSTEM_ALERT_WINDOW`, legacy external storage) | `app.json` `android.blockedPermissions`; main manifest cleanup | Pass | Keep blocked permissions gate in CI | `npm run security:check:android-manifest` | Play Console permissions declaration |
| Google Play | Backup hardening for sensitive app data | `android/app/src/main/AndroidManifest.xml` (`allowBackup=false`) | Pass | Keep backup disabled | `npm run security:check:android-manifest` | Play review notes |
| Apple + Google | Auth required for account-sensitive operations | `backend/supabase/functions/state-sync/index.ts`, `account-delete/index.ts`, `ai-report/index.ts` | Pass | Keep bearer token verification and no anonymous access | Auth negative tests (`401` no/invalid token) | Security test evidence bundle |
| Apple + Google | AI route auth/entitlement hardening | `backend/supabase/functions/ai-assistant/index.ts` | Pass | Keep `REQUIRE_AUTH_FOR_AI=true`, `ALLOW_ANON_AI=false`, `ALLOW_AI_WITHOUT_ENTITLEMENT=false` | Auth + entitlement negative tests (`401/403`) | Security test evidence bundle |
| Apple + Google | CORS allowlist (no wildcard in production responses) | `backend/supabase/functions/_shared/cors.ts` + all edge functions | Pass | Keep `CORS_ORIGINS` configured per environment | Preflight tests from allowed/disallowed origins | Security test evidence bundle |
| Apple + Google | Deploy-time JWT policy for authenticated functions | `backend/package.json`, `backend/scripts/validate-supabase-deploy-scripts.mjs` | Pass | Keep `--no-verify-jwt` only for webhook ingress | `npm --prefix backend run supabase:functions:validate-deploy` | Deployment run logs |
| Apple + Google | Backend production env safety checks | `backend/scripts/validate-production-env.mjs` | Pass | Run before production deploys | `npm --prefix backend run security:validate:prod-env` | Deployment run logs |
| Apple + Google | Dependency vulnerability gate (critical/high) | root + backend audits | Pass | Keep audit gates in CI | `npm run security:audit` | Audit JSON reports |
| Apple | In-app account deletion capability | `src/screens/SettingsScreen.tsx`, `src/services/supabase.ts`, `backend/supabase/functions/account-delete/index.ts` | Pass | Keep deletion flow available to signed-in users | Manual deletion test | App Store review notes |
| Google Play | Public account deletion URL | In-app deletion exists; no public deletion page linked from Settings | Pending Manual | Decide whether to keep in-app-only deletion or publish a public deletion URL for Play declaration | Manual policy check in Play Console | Play account deletion declaration |
| Apple + Google | Privacy policy availability | `docs/store/privacy-policy.md` | Pass (Doc ready) | Publish to production HTTPS URL | Browser reachability check | Store listing URL field |
| Apple + Google | Data disclosure alignment (AI + cloud + billing) | `docs/store/apple-privacy-label.md`, `docs/store/google-data-safety.md` | Pass (Doc ready) | Fill store forms exactly per docs | Manual form completion checklist | Privacy labels / Data Safety form |
| Apple + Google | AI content reporting and abuse controls | `src/services/aiReport.ts`, `src/screens/AiAssistantScreen.tsx`, `backend/supabase/functions/ai-report/index.ts` | Pass | Keep reporting flow + rate limits enabled | Manual report flow test | Review notes |
| Google Play | Billing through approved purchase stack | `src/billing/*`, `react-native-purchases`, `backend/supabase/functions/revenuecat-webhook/index.ts` | Pass | Keep live billing config in production | Purchase/restore test run | Play billing declaration |
| Apple + Google | Production build environment safety (no preview/dev bypass) | `scripts/security/validate-eas-production-env.mjs` | Pass | Run before release build/submit | `npm run security:validate:eas-prod-env` | Build pipeline logs |
| Apple | Privacy manifest / required-reason APIs readiness | Expo/RN dependency stack; no custom iOS native folder committed | Pending Manual | Re-check generated iOS artifacts at build/export time | Build-time Xcode validation | App Store Connect upload result |
| Apple + Google | Release evidence archive | `scripts/security/collect-release-evidence.ps1`, `docs/security/evidence/*` | Pass | Run at RC cut and archive outputs | `npm run security:collect:evidence` | Evidence folder attachment |

## Notes

- Legacy Express backend (`backend/server.js`) is not treated as production API surface for store release.
- Edge Function CORS is fail-closed for browser origins unless explicitly allowlisted via `CORS_ORIGINS`.
- Native app requests without an `Origin` header remain allowed (mobile runtime behavior).
