# Local development

## Prerequisites

- Node.js and npm compatible with the versions selected by both package lockfiles.
- A MongoDB database reachable from the backend.
- Git access to this repository.

## Configure environment

Create `server/.env` from `server/.env.example`. Set at least `NODE_ENV=development`, `PORT`, `MONGODB_URI`, and a long random `TOKEN_KEY`. The main server bootstrap connects with `MONGODB_URI`; a legacy helper under `server/config/` references `DB_URL`, so avoid relying on that helper without reconciling the variable name.

Create `frontend/.env` from `frontend/.env.example`. Both examples now use port 5000 by default; if you change the backend `PORT`, update `REACT_APP_BASE_URL` to match.

Never commit `.env` files, real credentials, database exports, or user data.

## Trying native device ingestion locally

Create a device in the UI and choose **Direct device connection** to receive its per-device ingestion key. For local development, send structured readings to `http://localhost:<PORT>/api/ingest/readings` with `Authorization: Device <key>`; the server enforces HTTPS for this route in production. If exercising the TCP daemon, set `DEVICE_INGEST_GATEWAY_KEY` in `server/.env` and in the daemon process environment to the same generated secret. The detailed payload and gateway instructions are in [native device ingestion](native-device-ingestion.md).

## Install and start

From the repository root, use two terminals:

```powershell
cd server
npm install
npm run dev
```

```powershell
cd frontend
npm install
npm start
```

The frontend development server uses port 3002. The backend and frontend API origin examples both target port 5000. The frontend requires the environment value at build/start time.

Configure `EXTERNAL_API_BASE_URL` in `server/.env` for the upstream adapter. The example uses the documented HTTP endpoint. The landing-page contact form requires `CONTACT_RECIPIENT_EMAIL` and a configured Resend sender/key in production; local development can use the SMTP settings when available. It reports failure when mail delivery is not configured instead of claiming a message was sent.

## Build and quality checks

```powershell
cd frontend
npm run build
```

The backend package currently does not define an automated test suite (`npm test` is a placeholder). Add meaningful tests for authentication, authorization, ingestion, and critical data flows before relying on automated checks for releases.

## Change workflow

1. Identify the route, controller, model, and frontend consumer affected by a change.
2. Update the relevant docs with verified behavior and configuration.
3. Build the frontend and run the checks that exist for the changed code.
4. Review environment files and logs for accidental secrets or personal data.
5. Deploy through the intended GitHub branch and inspect runtime health and logs.
