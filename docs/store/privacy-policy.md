# Pace Privacy Policy

Last updated: March 3, 2026

This Privacy Policy explains how Pace ("we", "us", "our") handles personal data when you use the Pace mobile app.

## 1. Data We Collect

We collect the following categories of data:

- Account data: email address, authentication identifiers, sign-in provider metadata.
- App content data: task titles, completion states, reflections, reminder preferences, AI chat/report content you submit.
- Subscription data: entitlement status and billing-related metadata from RevenueCat and app stores.
- Device/app data: platform, app version, limited diagnostic/request IDs for security and support.
- Network metadata for abuse prevention: hashed IP/network indicators for AI report rate limiting.

## 2. Why We Process Data

We process data to:

- Create and manage your account.
- Provide app features (tasks, reminders, history, cloud sync).
- Provide AI assistant and voice-command features.
- Process subscriptions and restore purchases.
- Enforce abuse prevention, security controls, and policy compliance.
- Handle user support and AI content reports.

## 3. Where Data Is Stored

- Local app state is stored on device.
- Cloud account/state data is stored in Supabase.
- AI prompt/response processing uses configured AI providers through our secured backend functions.
- Billing entitlement data is synchronized via RevenueCat webhooks.

## 4. Data Sharing

We share data only with infrastructure/processors required to operate the app:

- Supabase (authentication, database, serverless functions)
- RevenueCat (subscription entitlement processing)
- AI provider(s) configured by backend environment (for assistant features)
- Optional alert email provider for AI report triage (if enabled)

We do not sell personal data.

## 5. Data Retention

- Account and cloud state data are retained while your account is active.
- AI report records are retained for moderation/security operations.
- Logs and rate-limit metadata are retained for security and operational integrity.
- You can request deletion by using in-app account deletion.

## 6. Account Deletion

You can permanently delete your account and associated cloud data:

- In-app: `Settings` -> `Delete account permanently`

Deletion is irreversible.

## 7. Security Measures

We use:

- Authenticated API access for account-sensitive routes.
- JWT validation and entitlement checks.
- CORS allowlisting for browser origins.
- Request size limits and rate limiting.
- Secret management outside the mobile client.
- HTTPS transport for production endpoints.

## 8. Children

Pace is not directed to children under 13 (or under local digital consent age where applicable).

## 9. International Transfers

Data may be processed in countries where our service providers operate.

## 10. Contact

For privacy questions, contact:

- Support URL: https://lionheart113322.github.io/Pace-tasks/support/
- Support email: chooicemovement@gmail.com

## 11. Changes to This Policy

We may update this policy. Material changes will be reflected by updating the "Last updated" date and publishing the revised policy URL in store listings.
