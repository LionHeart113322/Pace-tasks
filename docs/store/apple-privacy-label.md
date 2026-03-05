# Apple App Privacy Label Draft

Last updated: March 3, 2026  
Use this as the source of truth when filling App Store Connect privacy nutrition labels.

## Data Types Collected

### Contact Info
- Email Address
  - Purpose: Account management, authentication, support
  - Linked to user: Yes
  - Used for tracking: No

### User Content
- App content (tasks, reflections, AI messages/reports submitted by user)
  - Purpose: Core app functionality, cloud sync, AI features, abuse reporting
  - Linked to user: Yes
  - Used for tracking: No

### Purchases
- Subscription entitlement and purchase state metadata
  - Purpose: Billing and feature access control
  - Linked to user: Yes
  - Used for tracking: No

### Diagnostics
- Limited operational diagnostics (request IDs, error classes, abuse-rate signals)
  - Purpose: App functionality, fraud prevention, security
  - Linked to user: Yes (for account-level events)
  - Used for tracking: No

## Data Not Used for Tracking

- Pace does not use collected data for cross-app tracking.
- No third-party advertising SDK is configured.

## Sensitive Handling Notes

- Auth/session tokens are stored using platform-secure storage paths when available.
- Account deletion is available in-app.
- Cloud data access requires authenticated user context and user-scoped authorization controls.

## App Review Attachments

- Link privacy policy URL used in production listing.
- Provide account deletion instructions and test credentials in review notes.
- Confirm no ATT prompt is required unless tracking is added in future releases.
