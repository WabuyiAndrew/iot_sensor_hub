# Platform overview and architecture

## Purpose

bonaa is a web platform for monitoring connected IoT devices, sensor readings, tanks, alerts, and operational status. The repository contains a React single-page application and a Node.js/Express API backed by MongoDB.

## Runtime components

```mermaid
flowchart LR
  Browser[React web app] -->|HTTPS REST + HttpOnly session cookie| API[Express API]
  Browser <-->|WSS live updates| API
  API --> Mongo[(MongoDB Atlas)]
  API --> Email[Resend email API]
  API -->|HTTPS reads and scheduled fetches| Upstream[External IoT API]
```

- **Frontend:** `frontend/` uses React, React Router, Axios, and WebSocket context. `REACT_APP_BASE_URL` is compiled into the static bundle at build time.
- **Backend:** `server/server.js` mounts REST routers, authentication, health reporting, WebSocket support, and background work.
- **Database:** MongoDB stores users, devices, tanks, readings, and related operational records.
- **Upstream data service:** several device status, analytics, and sensor-reading operations call the fixed endpoint in `server/services/externalApiService.js`. The repository does not establish that devices send telemetry directly to this Express service.
- **Email:** password recovery uses Resend when configured; local SMTP is a development fallback.
- **Hosting:** the current demo runs as a Render Static Site plus a Render Web Service, with MongoDB Atlas.

## Main API areas

| Prefix | Purpose |
| --- | --- |
| `/api/users` | Login, logout, profile, password recovery, user administration |
| `/api/devices` | Device inventory, status, sensor history, device operations |
| `/api/tank-types` | Tank inventory and volume operations |
| `/api/sensor` | Sensor readings and analytics |
| `/api/volume-history` | Tank volume history |
| `/api/alerts` and `/api/thresholds` | Alerts and alert thresholds |
| `/api/blog` | Public articles and blog administration |
| `/api/proxy` | External sensor/service proxy operations |

Check each route file and controller for current methods, access rules, and payloads. This table is an orientation, not a complete API contract.

## Authentication flow

The browser receives a `bonaa_session` HttpOnly cookie after login. The JWT is not returned in login JSON. A separate non-secret `token=cookie-session` marker is used by frontend code for legacy authentication state; it is not a credential. Protected API requests validate the session and current user state. Password reset, password change, and logout increment the user's token version, invalidating existing JWTs. Current expiry is 24 hours, or 30 days with Remember me; idle expiry is not implemented.

## Live data

The UI opens a WebSocket for real-time events and retries temporary disconnections. REST endpoints remain the source for initial and historical data. Reconnect behavior and event payloads are implemented in `frontend/src/contexts/WebSocketContext.js` and the backend WebSocket handlers; verify both when changing event names or authentication. Some upstream HTTP calls currently disable TLS certificate validation; see [security and readiness](security-and-readiness.md). That must be corrected before production use.
