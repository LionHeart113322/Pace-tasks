# App Store + Play Review Notes Template

Last updated: March 3, 2026

Use this template when submitting builds.

## Demo/Test Account

- Email: `<reviewer-test-email>`
- Password: `<reviewer-test-password>`
- Notes: account has sample tasks and enabled cloud sync.

## Key Features to Validate

1. Account auth (email/password + Google sign-in)
2. Task creation, completion, and reminders
3. Voice task command flow (microphone permission required)
4. AI assistant responses and in-app AI report flow
5. Subscription purchase/restore path
6. Account deletion flow in-app

## Required URLs

- Privacy policy: `EXPO_PUBLIC_PRIVACY_POLICY_URL`
- Terms: `EXPO_PUBLIC_TERMS_URL`
- Support: `EXPO_PUBLIC_SUPPORT_URL`

## Security/Compliance Notes for Reviewers

- Production APIs are authenticated for account-sensitive operations.
- Browser CORS access is allowlisted via `CORS_ORIGINS`.
- Account deletion is available directly in-app.
- Dangerous Android permissions (`SYSTEM_ALERT_WINDOW`, legacy storage) are blocked.
- Backup is disabled for Android release build (`allowBackup=false`).

## If Review Team Needs Additional Access

- Contact email: `EXPO_PUBLIC_SUPPORT_EMAIL`
