# EAS Build Environment Setup

Use EAS environments so preview/production builds do not depend on local `.env` files.

If you build with the `development` profile, define the same variables in the `development` environment too.

## Required app variables

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_SUPABASE_REDIRECT_URL` (for this app: `checkinmvp://auth/callback`)
- `EXPO_PUBLIC_ENABLE_CLOUD_SYNC` (`true` or `false`)
- `EXPO_PUBLIC_SUPABASE_WEB_REDIRECT_URL` (web-only)
- `EXPO_PUBLIC_AI_FUNCTION_NAME` (optional, defaults to `ai-assistant`)
- `EXPO_PUBLIC_AI_REPORT_FUNCTION_NAME` (optional, defaults to `ai-report`)
- `EXPO_PUBLIC_SUPPORT_EMAIL` (optional, used for AI report fallback email)

## Example CLI setup

```bash
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value https://your-project.supabase.co --type string
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value your_anon_key --type string
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_REDIRECT_URL --value checkinmvp://auth/callback --type string
eas env:create --environment preview --name EXPO_PUBLIC_ENABLE_CLOUD_SYNC --value true --type string
eas env:create --environment preview --name EXPO_PUBLIC_AI_FUNCTION_NAME --value ai-assistant --type string
eas env:create --environment preview --name EXPO_PUBLIC_AI_REPORT_FUNCTION_NAME --value ai-report --type string
eas env:create --environment preview --name EXPO_PUBLIC_SUPPORT_EMAIL --value support@your-domain.com --type string

eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_URL --value https://your-project.supabase.co --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value your_anon_key --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_REDIRECT_URL --value checkinmvp://auth/callback --type string
eas env:create --environment production --name EXPO_PUBLIC_ENABLE_CLOUD_SYNC --value true --type string
eas env:create --environment production --name EXPO_PUBLIC_AI_FUNCTION_NAME --value ai-assistant --type string
eas env:create --environment production --name EXPO_PUBLIC_AI_REPORT_FUNCTION_NAME --value ai-report --type string
eas env:create --environment production --name EXPO_PUBLIC_SUPPORT_EMAIL --value support@your-domain.com --type string
```

## Build commands

```bash
eas build -p android --profile preview
eas build -p android --profile production
```
