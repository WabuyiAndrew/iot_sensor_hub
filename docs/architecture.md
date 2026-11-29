# Platform overview and architecture

## Purpose

bonaa is a web platform for monitoring connected IoT devices, sensor readings, tanks, alerts, and operational status. The repository contains a React single-page application and a Node.js/Express API backed by MongoDB.

## Runtime components

```mermaid
flowchart LR
  Browser[React web app] -->|HTTPS REST + HttpOnly session cookie| API[Express API]
  Browser <-->|WSS live updates| API
  API --> Mongo[(MongoDB Atlas)]
  Device[Native device firmware] -->|HTTPS readings + device key| API
  TCP[TCP FEDC sensor] -->|Trusted network| Gateway[TCP ingestion daemon]
  Gateway -->|HTTPS raw frame + gateway key| API
  API --> Email[Resend email API]
  API -->|Scheduled mirror and demo reads| Upstream[External IoT API]
```

- **Frontend:** `frontend/` uses React, React Router, Axios, and WebSocket context. `REACT_APP_BASE_URL` is compiled into the static bundle at build time.
- **Backend:** `server/server.js` mounts REST routers, authentication, health reporting, WebSocket support, and background work.
- **Database:** MongoDB stores users, devices, tanks, readings, and related operational records.
- **Native ingestion:** `POST /api/ingest/readings` accepts structured JSON using an individual device credential. `POST /api/ingest/raw-hex` accepts existing `FEDC` frames through the TCP daemon using a shared gateway credential. Both require the device to be registered as `dataSource: native`; Express persists readings in `SensorData`, then the database change stream distributes inserts to authorized WebSocket clients. See [native device ingestion](native-device-ingestion.md).
- **External data adapter:** devices with `dataSource: external_api` use the configured upstream service in `server/services/externalApiService.js`. The scheduler mirrors external readings into the same local sensor store. Native devices are excluded from external polling. This remains a demo/import source; frontend reads go through platform API contracts. The upstream base URL is configured with `EXTERNAL_API_BASE_URL`.
- **History and latest-reading reads:** interactive requests read the local MongoDB mirror only. External API scans run in the background ingestion job, protected by MongoDB leases so multiple API replicas do not run the same scheduled work. History reads use an indexed MongoDB cursor and bounded batches.
- **Idempotent ingestion:** native and external readings carry a stable `ingestionKey`; a sparse unique index prevents retries from creating duplicate rows. Run the documented index setup before deploying this version.
- **Job coordination:** external sync, liveness, cleanup, analytics processing, and summary jobs take short renewable leases in MongoDB. This prevents duplicate scheduled execution when the API is replicated; the lease collection is created automatically on first use.
- **Email:** password recovery uses Resend when configured; local SMTP is a development fallback.
- **Hosting:** the current demo runs as a Render Static Site plus a Render Web Service, with MongoDB Atlas.

## Main API areas

| Prefix | Purpose |
| --- | --- |
| `/api/users` | Login, logout, profile, password recovery, user administration |
| `/api/devices` | Device inventory, status, sensor history, device operations |
| `/api/tank-types` | Tank inventory and volume operations |
| `/api/sensor` | Sensor readings and analytics |
| `/api/ingest` | Authenticated native device readings and TCP raw frames |
| `/api/volume-history` | Tank volume history |
| `/api/alerts` and `/api/thresholds` | Alerts and alert thresholds |
| `/api/blog` | Public articles and blog administration |
| `/api/proxy` | External sensor/service proxy operations |

Check each route file and controller for current methods, access rules, and payloads. This table is an orientation, not a complete API contract.

## Authentication flow

The browser receives a `bonaa_session` HttpOnly cookie after login. The JWT is not returned in login JSON. A separate non-secret `token=cookie-session` marker is used by frontend code for legacy authentication state; it is not a credential. Protected API requests validate the session and current user state. Password reset, password change, and logout increment the user's token version, invalidating existing JWTs. Current expiry is 24 hours, or 30 days with Remember me; idle expiry is not implemented.

## Live data

The UI opens a WebSocket for real-time events and retries temporary disconnections. REST endpoints remain the source for initial and historical data. Reconnect behavior and event payloads are implemented in `frontend/src/contexts/WebSocketContext.js` and the backend WebSocket handlers; verify both when changing event names or authentication. The documented upstream endpoint uses plain HTTP; see [security and readiness](security-and-readiness.md) before using it with sensitive data.
