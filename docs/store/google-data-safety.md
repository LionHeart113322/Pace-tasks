# Google Play Data Safety Form Draft

Last updated: March 3, 2026

Use this draft to complete Play Console `App content` -> `Data safety`.

## Data Collection and Sharing Overview

- Data collected: Yes
- Data shared with third parties: Yes (service providers/processors only)
- Data encrypted in transit: Yes
- Users can request data deletion: Yes

## Data Types and Purposes

### Personal info
- Email address
  - Collected: Yes
  - Shared: With authentication infrastructure providers
  - Purpose: Account management, app functionality

### App activity / User-generated content
- Tasks, reflections, AI report content, AI prompts submitted in-app
  - Collected: Yes
  - Shared: With backend processors and AI provider endpoints
  - Purpose: App functionality, personalization, abuse prevention

### Financial info / Purchases
- Subscription entitlement status and billing event metadata
  - Collected: Yes
  - Shared: RevenueCat and app store billing infrastructure
  - Purpose: Subscription management

### Diagnostics
- Request IDs, limited error classes, hashed network abuse signals
  - Collected: Yes
  - Shared: Service providers for secure operation
  - Purpose: Security, fraud prevention, troubleshooting

## Security Practices

- HTTPS transport for production API endpoints.
- Authenticated access for account-sensitive APIs.
- Rate limits and payload validation on Edge Functions.
- No hard-coded server secrets in mobile app bundle.

## Data Deletion

- In-app deletion flow available in Settings.

## Compliance Notes

- Re-validate this form when adding new SDKs, analytics providers, or ad/tracking features.
