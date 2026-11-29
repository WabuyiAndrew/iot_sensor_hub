# Render deployment and operations

## Service layout

Deploy the `frontend/` directory as a Render Static Site and `server/` as a separate Render Web Service. Both can be connected to the same GitHub repository and branch. A static frontend and API are separate services with separate environment settings.

## Frontend Static Site

- Root directory: `frontend`
- Build command: `npm install && npm run build`
- Publish directory: `build`
- Build-time environment: `REACT_APP_BASE_URL=https://<backend-service>.onrender.com` (origin only; do not append `/api`)
- Configure SPA fallback/rewrite to `/index.html` if direct route refreshes return 404. The frontend build also copies `index.html` to `404.html` for static hosting fallback behavior.

Changing a frontend environment variable requires a new build/deploy because Create React App embeds it in compiled assets.

## Backend Web Service

- Root directory: `server`
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Bind to Render's injected `PORT`; do not hard-code a public port.
- Set `NODE_ENV=production`, `MONGODB_URI`, `TOKEN_KEY`, and `CLIENT_URL` to the exact frontend origin. Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` for production password recovery.
- If deploying the TCP ingestion daemon, set a high-entropy `DEVICE_INGEST_GATEWAY_KEY` in the backend and daemon environments with the same value. The daemon must forward to the backend over HTTPS, and its TCP listener should be reachable only from a trusted device network or VPN. Structured device ingestion uses per-device keys and does not require this shared gateway key.
- Configure any JWT issuer/audience overrides consistently across all processes. Do not place frontend URLs or secrets in source control.
- Set `MONGODB_MAX_POOL_SIZE`, `MONGODB_MIN_POOL_SIZE`, and `MONGODB_MAX_CONNECTING` based on the database connection budget and replica count. Defaults are 20, 2, and 4 per Node process; use a lower per-process pool when running more API or worker replicas.
- Before release, run `npm run ensure-scalability-indexes` from `server/` against the production database during an approved low-traffic window. The command creates indexes used for telemetry ranges, idempotent ingestion, and paginated device lists.

Use `SECURITY_DEPLOYMENT.md` for the current recommended response headers and cookie/security setup. Check that CSP `connect-src` allows the actual API and WSS backend hostnames.

## Database and email

Use a MongoDB database user scoped to the application's database and ensure network access permits Render. Use the HTTPS email API for deployed password reset. The code and `.env.example` files contain the current variables; verify variable names against the running server bootstrap before changing Render settings because older helper code may use legacy names.

## Release checklist

1. Review the GitHub commit and verify no secrets were added.
2. Check frontend build output and Render deploy logs.
3. Confirm backend health, database connectivity, CORS, login, logout, password recovery, REST, and WebSocket behavior.
4. Open the public site in a private browser window and refresh both public and protected routes.
5. Monitor Render logs and database health after release; retain a known-good commit for rollback.

## Free-tier limits

Render free web services may spin down after idle time, producing cold starts. Free resources are suitable for a demonstration and low-volume evaluation, not uptime guarantees, workload isolation, multi-instance scaling, or critical operational monitoring. External databases, email providers, and service limits have separate quotas and availability.
