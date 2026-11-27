# bonaa IoT Sensor Hub

bonaa is a water-asset operations platform for connected sensors, device health, alerts, and field visibility.

## Documentation

Start at the [platform documentation index](docs/README.md) for architecture, development setup, API overview, Render operations, and the security/readiness assessment.

## Local development

Run the backend and frontend in separate terminals:

```powershell
cd server
npm install
npm run dev
```

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm start
```

The backend listens on port `5001` when configured with `PORT=5001` in `server/.env`. The React development server uses port `3002`.

## Frontend API configuration

Set the backend origin in `frontend/.env`:

```dotenv
REACT_APP_BASE_URL=http://localhost:5001
```

This is the single frontend source of truth for HTTP requests and WebSocket connections. Keep the value as an origin without `/api`; the frontend derives `/api` endpoints and the matching `ws://` or `wss://` URL from it. After changing `.env`, restart the React development server because Create React App reads environment variables at startup.

The committed `frontend/.env.example` is a safe local-development template. Keep machine-specific values and credentials in ignored `.env` files.

## Public pages and assets

The landing page and blog share the same bonaa public navigation and visual system. Blog cards, article pages, empty/error states, and loading feedback use the platform's charcoal, warm-paper, orange, and yellow palette. The public favicon is `frontend/public/favicon.svg`; update `frontend/public/manifest.json` if the app name or icon changes.

Public icons are bundled with `lucide-react`; avoid adding third-party icon-font CDN stylesheets so pages do not rely on external storage access.
