# Operations runbook

This runbook covers the current Render-style deployment. Confirm actual service names, branch, URLs, database, and contacts with the service owner before using it during an incident. Do not copy secrets into tickets or chat.

## Service map

| Component | Responsibility | First check |
| --- | --- | --- |
| Render Static Site | Serves the compiled React UI | Site URL, latest deploy status, browser network console |
| Render Web Service | Express API and WebSocket endpoint | `/health`, service logs, latest deploy |
| MongoDB Atlas | Users and application records | Atlas cluster availability, network access, database user, backups |
| Resend | Password recovery mail | API key/sender configuration and provider delivery logs |
| Native devices and TCP gateway | First-party device readings | Device `lastSeen`/status, ingestion responses, WebSocket and database health |
| External IoT API | Demo/import upstream device/status/sensor data | `GET /api/proxy/health`, upstream owner/status |

## Routine release

1. Confirm the commit and target branch in GitHub.
2. Confirm the frontend service has `REACT_APP_BASE_URL` set to the backend origin and rebuild after changes.
3. Confirm backend environment variables and deploy the backend.
4. Deploy the frontend static site.
5. Check public pages, direct-route refresh, sign in/out, one authorized API view, sensor/tank data, alert access, and live WebSocket reconnect.
6. Check runtime logs for repeated errors. Record commit IDs and outcome in the team's change log.

Before deploying a release that adds database indexes, run `cd server; npm run ensure-scalability-indexes` against the configured database using an identity allowed to create indexes. Review the expected index build impact for large collections before running it during peak traffic.

## Health checks and caveat

- `GET /health` reports status, DB connection, uptime, memory, WebSocket connections, scheduler, and change streams.
- Current implementation always sends HTTP 200, even if its JSON body says `DEGRADED` or `ERROR`. Inspect the response body; an uptime checker that relies only on HTTP code can report a false healthy state.
- `GET /api/proxy/health` checks the upstream API; `GET /api/sensor/health` is a lightweight route response and should not be treated as proof that every upstream operation works.

## Incident triage

### Site is blank or JavaScript fails

1. Inspect browser console and network requests for the first error.
2. Check the static-site deploy status and whether the build used the correct `REACT_APP_BASE_URL`.
3. Verify CSP `connect-src` includes the deployed HTTPS and WSS API origins.
4. Rebuild the frontend after correcting build-time environment values.

### Login or API calls fail

1. Check backend service status/logs and `GET /health` body.
2. Verify `MONGODB_URI`, `TOKEN_KEY`, `CLIENT_URL`, `NODE_ENV`, and frontend origin are set correctly. Never include their values in a support ticket.
3. Check CORS/preflight responses and cookie settings in browser network tools.
4. A `401` indicates missing/expired/invalid authentication; sign in again. A `403` indicates the account lacks permission; check its role and resource assignment.
5. If a Render free service recently slept, allow for cold start, then retry once.

### Device or sensor information is stale/unavailable

1. Identify whether the device uses `native` or `external_api` and check the response `source` where available.
2. For native devices, confirm the serial number, active registration, device key (or gateway key), HTTPS path, accepted HTTP response, `lastSeen`, and persisted `SensorData` row. For the TCP path, confirm the daemon can reach Express and the gateway key matches on both services.
3. For external API devices, check backend logs for upstream timeout/certificate errors and check upstream provider status.
4. Confirm the measurement timestamp and device assignment. Native devices are marked offline after the configured missed-reading interval (`NATIVE_DEVICE_OFFLINE_AFTER_SECONDS`, default 300 seconds).
5. Do not use the current external API integration with sensitive production data while its configured endpoint uses plain HTTP.

### Password recovery mail is not delivered

1. Confirm `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are configured in the backend environment.
2. Check sender/domain verification and provider delivery logs.
3. Avoid using SMTP on Render free services; do not expose reset tokens in logs.
4. The app logs a provider email ID when Resend accepts a reset message. Use that ID in Resend’s Emails/Logs view to distinguish accepted/sent from delivered, bounced, delayed, or suppressed. Provider acceptance alone does not guarantee inbox placement.

## Rollback and recovery

- **Application rollback:** use Render's deploy history to redeploy a known-good commit after assessing database compatibility. Verify UI, API, and data behavior afterward.
- **Database recovery:** follow the configured MongoDB Atlas backup/restore process. This repository does not establish that backups are enabled or specify a recovery point/time objective. The service owner must record the backup policy and practice restoration before production use.
- **Security incident:** disable or rotate affected credentials at their provider, rotate `TOKEN_KEY` if signing-key exposure is suspected (this invalidates sessions), preserve relevant logs, assess data access, and follow the organization's incident notification obligations.

## Operational records to maintain

Keep a private, access-controlled record of service owners, escalation contacts, public URLs, deployment commit IDs, backup schedule and restore evidence, approved maintenance windows, and incident decisions. Do not store secret values in this document.
