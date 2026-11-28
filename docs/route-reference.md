# Backend route reference

This table covers route groups mounted by `server/server.js`, reviewed 28 November 2026. Prefixes are relative to the API origin. The `user`, `technician`, and `admin` labels describe route middleware; controllers can add further ownership checks. Validate actual access in code before changing roles or publishing a formal OpenAPI contract.

## Health and external service

| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Returns process, DB, WebSocket, scheduler, memory, and environment details. Always responds HTTP 200 in current implementation, including degraded states. |
| `GET` | `/api/sensor/health` | Public | Sensor/external API proxy health response. |
| `GET` | `/api/proxy/health` | Public | Checks external API health. |
| `GET` | `/api/devices/status` | Public | Device status list route is registered before device authentication middleware. Review whether public exposure is intended. |
| `POST` | `/api/contact` | Public; rate limited | Sends the landing-page contact form to `CONTACT_RECIPIENT_EMAIL`; requires a configured email provider. |

## Users (`/api/users`)

| Method | Path | Access |
| --- | --- | --- |
| `POST` | `/login` | Public |
| `POST` | `/verify` | Public; token verification helper |
| `POST` | `/forgot-password` | Public; rate limited |
| `POST` | `/reset-password` and `/reset-password/:token` | Public; rate limited |
| `POST` | `/logout` | Authenticated |
| `GET` | `/profile`, `/me` | User/admin |
| `PUT` | `/profile`, `/change-password` | User/admin |
| `GET` | `/`, `/stats` | Admin |
| `POST` | `/` | Admin; create user |
| `GET` | `/:id` | User/admin; ownership middleware applies |
| `PUT`, `DELETE` | `/:id` | Admin |

## Devices (`/api/devices`)

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/status` | Public |
| `GET` | `/` | Admin |
| `POST` | `/` | Admin |
| `GET` | `/my-devices` | User/admin/technician |
| `GET` | `/unassigned`, `/tank-capable`, `/stats` | Admin |
| `POST` | `/link-to-tank` | Admin |
| `DELETE` | `/unlink-from-tank/:deviceId` | Admin |
| `GET` | `/all-sensor-data` | Admin |
| `GET` | `/sensor-data/my-devices`, `/sensor-data/latest/:deviceId`, `/sensor-data/history/:deviceId` | User/admin/technician |
| `POST` | `/:id/ingest-key` | Admin; rotates the key for a native device and returns it once |
| `POST` | `/:deviceId/process-volume` | User/admin/technician; controller handles resource checks |
| `GET` | `/:id` | User/admin/technician |
| `PUT`, `DELETE` | `/:id` | Admin |

Device status handlers call an external API in parts of the implementation. Check the source and returned `source` metadata when diagnosing data freshness.

## Tanks (`/api/tank-types`)

All routes require authentication. `GET /`, `GET /user/accessible`, `GET /:id`, `GET /:id/latest-volume`, and `POST /:id/trigger-volume` allow user/admin/technician at route level. `POST /` and `PUT`/`DELETE /:id` are admin-only. `POST /:id/recalculate-volume` allows admin/technician.

## Sensor data and analytics (`/api/sensor`)

All routes below require authentication except the listed health endpoint.

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/health` | Public |
| `GET` | `/sensor-data`, `/analytic-data`, `/historical-analytics`, `/historical-range`, `/latest-analytics/:serialNumber`, `/device/:serialNumber/:parameter`, `/:id` | Authenticated; verify ownership/filtering in controller |
| `DELETE` | `/cleanup` | Admin |
| `POST` | `/scheduler/start`, `/scheduler/stop`, `/scheduler/trigger/ingestion`, `/scheduler/trigger/cleanup` | Admin |
| `GET` | `/scheduler/status` | Admin |
| `POST` | `/alert-cache/clear`, `/alert-cache/reload` | Admin |
| `GET` | `/alert-cache/status` | Admin |

## First-party device ingestion (`/api/ingest`)

These ingestion routes write normalized readings to the platform's `SensorData` collection. Readings are broadcast to authenticated WebSocket clients after persistence. Register a native device first; the frontend can issue the individual device key when creating it. See [native device ingestion](native-device-ingestion.md) for TCP gateway configuration and full guidance.

| Method | Path | Authentication |
| --- | --- | --- |
| `POST` | `/readings` | `Authorization: Device <per-device-key>`; device must be registered with `dataSource: native` |
| `POST` | `/raw-hex` | `Authorization: Gateway <DEVICE_INGEST_GATEWAY_KEY>`; used by the TCP ingestion daemon |

Structured reading example:

```json
{
  "deviceNumber": "16098522754E",
  "timestamp": "2026-11-28T07:00:00Z",
  "readings": { "level": 2.97 }
}
```

Never send device or gateway credentials over public plain HTTP. For the TCP daemon, expose its listening port only to a trusted network or VPN and forward to Express over HTTPS in deployment.

`/readings` authenticates each device with its own key. `/raw-hex` authenticates the TCP daemon with the shared `DEVICE_INGEST_GATEWAY_KEY`; the gateway route maps the decoded serial number to an existing native device. Do not treat the gateway key as a per-device credential.

Some read endpoints proxy the configured upstream service, while MongoDB models also exist for local sensor data. Confirm source and persistence semantics for each integration before building against it.

## Alerts and thresholds

| Prefix | Method and path | Access |
| --- | --- | --- |
| `/api/alerts` | `GET /`, `/stats`, `/device-stats`, `GET /:id`, `PUT /:id` | Authenticated; update controller performs authorization checks |
| `/api/alerts` | `POST /process/:deviceId`, `POST /clear-cache`, `DELETE /:id` | Admin |
| `/api/thresholds` | `GET /`, `GET /:id` | User/admin/technician |
| `/api/thresholds` | `POST /`, `PUT /:id`, `DELETE /:id`, `GET /stats`, `POST /initialize-defaults` | Admin |

## Volume history (`/api/volume-history`)

All routes require authentication. `POST /`, `GET /:tankId`, `GET /:tankId/summary`, and `GET /:tankId/latest` allow user/admin/technician at route level; `DELETE /:id` is admin-only. Controller-level tank access must still be respected.

## Blog (`/api/blog`)

`GET /` and `GET /slug/:slug` are public. All routes after them require an admin: `POST /`, `GET /stats`, `PUT /:id`, and `DELETE /:id`.

## Proxy (`/api/proxy`)

`GET /health` is public. `GET /device-status`, `/analytics-data`, and `/sensor-data` require authentication.

## Scheduler operations (`/api/scheduler`)

These routes are registered directly in `server.js` rather than in a router. They require an authenticated administrator.

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/status` | Admin |
| `POST` | `/start`, `/stop`, `/process-data`, `/cleanup`, `/generate-summary` | Admin |

## Route groups present in source but not mounted

The current `server.js` mount list does not include `AuthRoute.js`, `system-routes.js`, `analyticsRoutes.js`, `sensorDataRoutes.js`, or `materialRoutes.js`. Do not assume routes defined only in those files are available in the deployed API.
