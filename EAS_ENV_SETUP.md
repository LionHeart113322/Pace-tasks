# EAS Build Environment Setup

Use EAS environments so preview/production builds do not depend on local `.env` files.

If you build with the `development` profile, define the same variables in the `development` environment too.

## Required variables

Set these in both `preview` and `production` unless marked otherwise:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_SUPABASE_REDIRECT_URL` (this app uses `checkinmvp://auth/callback`)
- `EXPO_PUBLIC_SUPABASE_WEB_REDIRECT_URL`
- `EXPO_PUBLIC_ENABLE_CLOUD_SYNC` (`true` or `false`)
- `EXPO_PUBLIC_PRIVACY_POLICY_URL` (HTTPS URL)
- `EXPO_PUBLIC_TERMS_URL` (HTTPS URL)
- `EXPO_PUBLIC_SUPPORT_URL` (HTTPS URL)

Optional:

- `EXPO_PUBLIC_AI_FUNCTION_NAME` (defaults to `ai-assistant`)
- `EXPO_PUBLIC_AI_REPORT_FUNCTION_NAME` (defaults to `ai-report`)
- `EXPO_PUBLIC_SUPPORT_EMAIL` (AI report fallback email)

## Production safety requirements

For production builds, these must not enable dev/test bypass behavior:

- `EXPO_PUBLIC_PLAN_TIER_PREVIEW` must be empty
- `EXPO_PUBLIC_DEV_BYPASS_ENABLED` must be `false`
- `EXPO_PUBLIC_DEV_BYPASS_EMAILS` must be empty
- `EXPO_PUBLIC_REQUIRE_AUTH_FOR_AI` must not be `false` (if set)
- `EXPO_PUBLIC_ALLOW_ANON_AI` must not be `true` (if set)
- `EXPO_PUBLIC_ALLOW_AI_WITHOUT_ENTITLEMENT` must not be `true` (if set)

## Example CLI setup

```bash
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https://your-project.supabase.co --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value your_anon_key --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_REDIRECT_URL --value checkinmvp://auth/callback --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_WEB_REDIRECT_URL --value https://your-app.example.com/auth/callback --type string
eas env:create --environment production --name EXPO_PUBLIC_ENABLE_CLOUD_SYNC --value true --type string
eas env:create --environment production --name EXPO_PUBLIC_PRIVACY_POLICY_URL --value https://your-app.example.com/privacy --type string
eas env:create --environment production --name EXPO_PUBLIC_TERMS_URL --value https://your-app.example.com/terms --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPPORT_URL --value https://your-app.example.com/support --type string
```

## Release validation commands

Run before submitting store builds:

```bash
npm run security:validate:eas-prod-env
npm run security:check:android-manifest
npm run security:audit
npm --prefix backend run supabase:functions:validate-deploy
SUPABASE_DEPLOY_ENV=production npm --prefix backend run security:validate:prod-env
```

## Build commands

```bash
eas build -p android --profile preview
eas build -p android --profile production
eas build -p ios --profile production
```
