# Google Play Account Deletion Declaration

Last updated: March 3, 2026

Use this when completing Play Console account deletion requirements.

## In-App Deletion

- Path: `Settings` -> `Delete account permanently`
- Behavior: Deletes authenticated user account and associated cloud data.
- Confirmation: Explicit destructive confirmation dialog shown before final action.

## Deletion Scope

- Authentication account record
- Cloud app state and user-linked data stored with account foreign keys
- User can no longer sign in after deletion

## Verification Checklist

- Deletion endpoint rejects missing/invalid bearer tokens
- Deleted user cannot sign in afterward
- In-app deletion produces permanent delete behavior
