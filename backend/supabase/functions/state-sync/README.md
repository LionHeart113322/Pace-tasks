# State Sync Edge Function

Actions:
- `load_state`: authenticated read from `user_app_state`
- `save_state`: authenticated write with free-tier limit validation

Free-tier `save_state` enforces:
- max 2 check-in times
- max 7 active daily tasks
- max 7 active one-time tasks
- no new `important=true`
- no new/increased reminder counts above 1 for timed daily/one-time tasks

Before returning a 403, the function performs one RevenueCat reconciliation attempt using `REVENUECAT_SECRET_API_KEY`.