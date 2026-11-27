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
| `/api/volume-history` | Volume history queries and administrative maintenance |
| `/api/alerts` | Alert queries and management |
| `/api/thresholds` | Alert threshold management |
| `/api/blog` | Public article list/detail and content administration |
| `/api/proxy` | Proxied status and sensor service queries |

The precise route methods, authorization middleware, validation, and response shapes are defined in `server/routes/` and `server/controllers/`. Treat those files as authoritative. Before publishing a formal OpenAPI contract, enumerate all mounted routes and verify schemas against controller behavior; this document intentionally does not guess at undocumented payloads.

## Health

`GET /health` exposes health information used for operational diagnosis. The current payload includes database, WebSocket, scheduler, memory, and runtime details; restrict or minimize this response if it is exposed to the public internet, since it reveals internal operational information. It currently responds with HTTP 200 even when the JSON body reports `DEGRADED` or `ERROR`.

## Errors and retries

Clients should distinguish authentication failures (`401`), authorization failures (`403`), validation failures (`4xx`), and transient server/network failures (`5xx` or no HTTP response). Avoid retrying non-idempotent writes automatically unless the operation has an idempotency mechanism.
