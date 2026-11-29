# API overview

The API is served by the backend origin and is mounted below `/api`. For example, if the backend origin is `https://api.example.com`, the user login route is `POST https://api.example.com/api/users/login`. This page is an overview; the [verified mounted route reference](route-reference.md) is the detailed route list.

## Authentication

Browser login uses a secure HttpOnly cookie and `withCredentials`; do not copy session JWTs into frontend storage or documentation. Cross-origin browser requests require the configured frontend origin and cookie settings. A `401` means the request is unauthenticated or the session is invalid/expired. A `403` means the authenticated user is not permitted to perform that operation.

## Endpoint groups

| Group | Common operations |
| --- | --- |
| `/api/users` | `POST /login`, `POST /logout`, `GET /profile`, `PUT /profile`, password recovery, admin user management |
| `/api/devices` | Device lists, status, sensor readings/history, and device-to-tank actions |
| `/api/tank-types` | Tank lists/details, volume retrieval, recalculation, and admin tank management |
| `/api/sensor` | Raw sensor data, analytics, historical ranges, and administrative cleanup/threshold operations |
| `/api/ingest` | First-party device readings and TCP gateway raw frames |
| `/api/volume-history` | Volume history queries and administrative maintenance |
| `/api/alerts` | Alert queries and management |
| `/api/thresholds` | Alert threshold management |
| `/api/blog` | Public article list/detail and content administration |
| `/api/contact` | Public, rate-limited landing-page contact form |
| `/api/proxy` | Proxied status and sensor service queries |

The precise route methods, authorization middleware, validation, and response shapes are defined in `server/routes/` and `server/controllers/`. Treat those files as authoritative. Before publishing a formal OpenAPI contract, enumerate all mounted routes and verify schemas against controller behavior; this document intentionally does not guess at undocumented payloads.

`POST /api/contact` accepts `{ "name", "email", "subject", "message" }`. It returns success only after the configured provider accepts the email. Configure `CONTACT_RECIPIENT_EMAIL` and Resend credentials in production; SMTP is available as a local development fallback.

## Native device ingestion

Native devices post to the platform API, not directly to MongoDB or the external provider. Register them in **Devices** with **Direct device connection** selected; the create response includes a per-device key once. The database stores only its hash. Send structured readings to `POST /api/ingest/readings` with `Authorization: Device <per-device-key>`, or use the TCP gateway route for supported `FEDC` frames. The TCP daemon uses a separate `DEVICE_INGEST_GATEWAY_KEY`. Both routes persist into the platform sensor store; see the [ingestion guide](native-device-ingestion.md) for payloads and setup.

Native ingestion routes require HTTPS in production. Do not put device or gateway keys in browser code, URLs, logs, or source control. The shared gateway key is only for the TCP daemon path; structured devices use their individual key.

## Platform-owned sensor history

The frontend reads history through `GET /api/sensor/historical-range?deviceNumber=<serial>&from=YYYY-MM-DD&to=YYYY-MM-DD&groupBy=hour|day|week|month`. The range includes both calendar dates. History requests read only the platform database; external synchronization is performed by the background worker. The response contains `points` with UTC bucket `timestamp`, `sampleCount`, and a `values` map. Each metric entry contains `average`, `min`, `max`, `last`, and its own `count`; missing metrics are omitted rather than represented as zero. `summary` contains the same statistics across the range. `source` identifies native readings or the external mirror. `coverageComplete` is `true` for native data and `null` for external mirrors because the upstream API does not expose enough cursor/filter information to prove full-range coverage.

`GET /api/devices` and `GET /api/devices/my-devices` accept `page` and `limit` for paginated results (`limit` is capped at 100). Paginated responses include `page`, `pageSize`, `total`, and `totalPages`. Requests without those parameters retain the legacy full-list response for existing integrations.

The WebSocket `get_data` request supports `system_health`, `system_stats`, `dashboard_stats`, and `scheduler_status`. Data-request failures use `type: "data_error"` and include the requested `dataType` and `requestId` so the matching client request can end cleanly.

The legacy `/api/sensor/analytic-data` and `/api/sensor/historical-analytics` aliases return this same platform history contract. They no longer return the external provider's array-only analytics shape.

Current reading cards use the latest stored sensor record, not a historical bucket average. `lastSeen` is the receive time of actual telemetry. External status polls update `lastStatusCheck` and observed online/offline state but do not invent a telemetry timestamp. New devices start offline until a telemetry reading or supported external status response is observed; maintenance is an operator-set override.

## Health

`GET /health` exposes health information used for operational diagnosis. The current payload includes database, WebSocket, scheduler, memory, and runtime details; restrict or minimize this response if it is exposed to the public internet, since it reveals internal operational information. It currently responds with HTTP 200 even when the JSON body reports `DEGRADED` or `ERROR`.

## Errors and retries

Clients should distinguish authentication failures (`401`), authorization failures (`403`), validation failures (`4xx`), and transient server/network failures (`5xx` or no HTTP response). Avoid retrying non-idempotent writes automatically unless the operation has an idempotency mechanism.
