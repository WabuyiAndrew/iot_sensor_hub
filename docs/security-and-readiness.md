# Security model and production readiness

## Current security behavior

- Browser authentication uses an HttpOnly session cookie; the frontend's readable cookie marker is not a credential.
- JWT verification checks the configured signing key, algorithm, issuer, audience, and expiry.
- The user's token version is checked so password changes, password resets, and logout can invalidate existing tokens.
- The backend applies role checks to many administrative routes and configures CORS and browser security middleware.
- Cookie-authenticated write requests and WebSocket connections have origin checks. Review the middleware and route definitions for the exact behavior of each endpoint.
- Password recovery email should use Resend in production. Do not use SMTP credentials on Render free services.

## Known limitations and risks

- There is no idle session timeout. The absolute JWT/cookie lifetime is 24 hours, or 30 days with Remember me. A hard refresh does not clear the cookie.
- The current free hosting layout has cold starts and a single backend instance; it does not provide high availability or horizontal scale.
- Backend `npm test` is a placeholder rather than a working automated test suite. A successful frontend build does not validate API authorization, sensor data correctness, or deployment headers.
- The repository has several legacy routes/helpers and diagnostic logs. Confirm which routes are mounted and remove or protect debug-only operations before a public commercial launch.
- Rate limiting, MongoDB connection/index behavior, WebSocket fan-out, and scheduled jobs need load and failure testing before scaling beyond a small demo.
- The free tier does not provide production-grade monitoring, alerting, backups, or recovery guarantees by itself. Configure and test these with the database and hosting providers.

## Honest readiness assessment

**Suitable for an MVP demo and controlled pilot after a release checklist. Not yet something I would label production-ready for critical or broad public use.** The app has a useful end-to-end feature base and several security controls, but production readiness also requires repeatable tests, session idle policy, backup/restore drills, observability, dependency/vulnerability review, capacity testing, and a defined support/incident process. A clean frontend build alone cannot establish those guarantees.

## Recommended next steps

1. Add backend integration tests for login/session expiry/revocation, role and ownership boundaries, CORS/CSRF behavior, and critical device/tank workflows.
2. Choose and implement an explicit idle timeout server-side, with clear behavior for Remember me and multiple devices.
3. Verify every mounted route's authorization and validation; remove dead/duplicate legacy routes and development diagnostics from production.
4. Review dependency audit findings individually; update safely and rerun the relevant build and security checks.
5. Set up database backups and perform a restore drill; add error monitoring, uptime checks, and alerts for failed ingestion, database outages, and WebSocket/API errors.
6. Load-test login, dashboard polling, sensor ingestion, and WebSocket reconnects using expected pilot traffic; tune indexes and connection pools based on measurements.
7. Move from free-tier hosting before relying on the service for time-sensitive operational decisions.

## Security configuration references

See [SECURITY_DEPLOYMENT.md](../SECURITY_DEPLOYMENT.md) for deployment headers and secret configuration. Never paste production secrets, reset tokens, or raw user data into issue reports or logs.
