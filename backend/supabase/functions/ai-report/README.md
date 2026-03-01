# ai-report

Authenticated AI response reporting endpoint.

- Method: `POST`
- Auth: bearer token required
- Stores reports in `public.ai_content_reports`
- Applies per-user and per-IP rate limits
- Optionally sends alert email when `REPORT_ALERT_EMAIL_TO` and `RESEND_API_KEY` are configured

Required request fields:

- `reason`
- `assistantMessage`

Optional fields:

- `userMessageContext`
- `conversationId`
- `messageId`
- `screen`
- `appVersion`
- `platform`

Expected response:

```json
{ "ok": true, "reportId": "...", "requestId": "..." }
```
