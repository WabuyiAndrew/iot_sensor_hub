# bonaa IoT Platform

bonaa is a multi-sensor IoT monitoring and operations platform. It brings connected-device inventory, telemetry, status, alerts, analytics, and field context into one workspace. Tank and volume monitoring is one supported workflow within the broader sensor platform.

The repository contains a React single-page web application and a Node.js/Express API backed by MongoDB. Some sensor/status/analytics views also read from an external IoT API. See [architecture](docs/architecture.md) for the data-source boundaries and [security readiness](docs/security-and-readiness.md) for known release blockers.

## What the app currently supports

- Fleet-level and per-device monitoring, device inventory, status, location, and telemetry views.
- Sensor readings and historical/analytic views across supported sensor types, including environmental and level sensors.
- Alert review and threshold configuration.
- Tank configuration, device association, and calculated volume/history workflows.
- Role-based user access, user administration, profile/password recovery, and public/admin-managed blog pages.
- REST APIs and WebSocket updates for the browser application.

Availability and data freshness depend on account permissions, service configuration, device assignments, and the external data source. This repository does not establish a sensor accuracy or service-availability guarantee.

## Documentation

Use the [documentation index](docs/README.md) to choose the right guide:

- [Stakeholder brief](docs/stakeholder-brief.md)
- [End-user guide](docs/user-guide.md)
- [Architecture and data model](docs/architecture.md) · [data model details](docs/data-model.md)
- [Development setup](docs/development.md)
- [Mounted API route reference](docs/route-reference.md)
- [Render deployment](docs/deployment.md) · [operations runbook](docs/operations-runbook.md)
- [Security and production readiness](docs/security-and-readiness.md)

## Local development

The backend defaults to port `5000`; the frontend development server uses port `3002`. Configure the API URL to match the backend port.

1. Create `server/.env` from `server/.env.example`. Set `MONGODB_URI` to a development MongoDB database and `TOKEN_KEY` to a long random secret. The API uses `PORT=5000` unless changed.
2. Create `frontend/.env` from `frontend/.env.example` and set:

   ```dotenv
   REACT_APP_BASE_URL=http://localhost:5000
   ```

3. Start each service in a separate terminal:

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

The frontend embeds `REACT_APP_BASE_URL` at build/start time. Restart the development server after changing it. Never commit `.env` files or production credentials.

## Production status

The app is suitable for a non-sensitive demo while known limitations are addressed. **Do not use the external sensor API integration with real or sensitive production data until its TLS certificate validation issue is fixed and verified.** The [security readiness assessment](docs/security-and-readiness.md) documents this and other required production work.

## Branding and public assets

The public favicon is `frontend/public/favicon.svg`; update `frontend/public/manifest.json` when the product name or app icon changes. Icons use bundled `lucide-react` assets.
