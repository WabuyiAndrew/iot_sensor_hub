# Security model and production readiness

**Review date:** 27 November 2026. This is a source-code review, not a penetration-test certification. Render dashboard configuration and live deployment behavior were not independently inspected.

## Controls found in the code

- Browser authentication uses an HttpOnly `bonaa_session` cookie. The readable frontend `token=cookie-session` value is only a UI marker, not a credential.
- JWT verification constrains algorithm, issuer, audience, signature, and expiry. The API compares the token version against the current user record.
- Password changes, password resets, and logout increment the token version, which invalidates older tokens (including other sessions for the account).
- Many routes use role middleware; controllers also implement resource checks in selected flows. See the [route reference](route-reference.md), and review each controller for object-level access.
- CORS/origin checks, security headers, request size limits, and rate limits are configured in the server bootstrap. The rate limiter stores counters in MongoDB.
- Production password recovery is intended to use Resend over HTTPS.

These controls reduce risk but do not prove all API paths are secure. Exact deployment response headers still need verification at the public host.

## Production-blocking issues

1. **The configured upstream uses unencrypted HTTP.** `EXTERNAL_API_BASE_URL` defaults to the documented plain HTTP endpoint. The adapter does not follow redirects, so an HTTP-to-HTTPS redirect is reported as an upstream configuration error instead of being followed into a TLS failure. Traffic to the documented endpoint can be observed or modified in transit. Do not send sensitive production data through this integration; use a provider endpoint with valid HTTPS before production use.
2. **Public diagnostics need tightening.** `/health`, `/api/proxy/health`, `/api/sensor/health`, and `/api/devices/status` are public. `/health` returns runtime, memory, database, scheduler, and WebSocket details and responds HTTP 200 even when its body reports degraded status. Minimize public data and provide an accurate health status to the host.
3. **No idle session expiry exists.** Current absolute expiry is 24 hours or 30 days with Remember me. A hard refresh preserves the HttpOnly cookie. Choose and enforce a server-side idle policy.
4. **Backend automated tests are absent.** `server/package.json` has a placeholder test command. Frontend compilation is not evidence that authorization, ingestion, or business logic is correct.

## Additional risks to resolve

- Free hosting may cold-start and runs without availability guarantees; current setup is not configured for multi-instance resilience.
- Some external URLs and accepted origins are hard-coded. Move environment-specific endpoints and allowlists to deployment configuration.
- Source includes legacy route files that are not mounted, debug logging, and operations that may be placeholders. See [route reference](route-reference.md) and verify public surfaces before release.
- Rate limiting, query/index behavior, WebSocket reconnect/fan-out, scheduled jobs, and DB pool settings have not been load-tested against an agreed traffic target.
- Backup, restore, retention, monitoring, alerting, privacy, and incident response are not guaranteed by this codebase. They require provider configuration and rehearsed operational procedures.
- Dependency audit findings must be reviewed against the current lockfiles and runtime; do not apply force upgrades without compatibility review.

## Readiness judgment

**Not ready for production use with real or sensitive data while the upstream integration uses plain HTTP.** For a non-sensitive demo, the app has a useful MVP feature base and several meaningful controls. It is not ready for critical or broad public use: that also requires tested authorization boundaries, session idle policy, backups and restore drills, monitoring, dependency review, capacity testing, support ownership, and a release process.

## Recommended release gates

1. Move the upstream integration to a provider endpoint with valid HTTPS and configure it through `EXTERNAL_API_BASE_URL`.
2. Reduce public diagnostics and make health status reflect unhealthy dependencies.
3. Add integration tests for login, revocation, role/ownership boundaries, CSRF/CORS, device/tank flows, ingestion, and alert behavior.
4. Implement an idle session timeout server-side and document its effect on Remember me and concurrent devices.
5. Audit all mounted routes, object-level authorization, validation, data exposure, and administrative operations.
6. Review dependency vulnerabilities and update safely with appropriate checks.
7. Configure automated backups, perform a restore drill, and define retention and incident owners.
8. Add error monitoring, uptime checks, and alerts for DB, ingestion, API, and WebSocket failures.
9. Load-test realistic traffic and move off free-tier hosting before time-sensitive operational use.

## Related configuration

See [SECURITY_DEPLOYMENT.md](../SECURITY_DEPLOYMENT.md) for proposed Render response headers and secret setup. Verify the actual response headers in a browser or external header inspection after deployment; a Markdown file does not apply headers by itself. Never paste production secrets, reset tokens, or personal sensor data into logs or support reports.
