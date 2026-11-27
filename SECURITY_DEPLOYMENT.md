# bonaa security and Render setup

## Required production secrets

Set these in the backend Render service environment. Do not commit the values:

- `TOKEN_KEY`: a newly generated random value with at least 32 bytes of entropy.
- `MONGODB_URI`: a database user limited to the application database, not an Atlas owner account.
- `CLIENT_URL`: the exact frontend origin, such as `https://bonaa.onrender.com`.
- `RESEND_API_KEY` and `RESEND_FROM_EMAIL`: use a verified sender/domain for password reset mail.

The backend uses SMTP only as a local development fallback. Render's free web services block outbound SMTP ports 25, 465, and 587, so configure a mail API over HTTPS for deployed password recovery.

## Frontend response headers

The frontend is a Render Static Site, so configure response headers in its Render Dashboard under **Settings → Headers**, for the path `/*`. The dashboard is required because a static build cannot attach HTTP response headers itself. Start with:

```text
Content-Security-Policy: default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https:; font-src 'self' data: https:; img-src 'self' data: blob: https:; connect-src 'self' https://server-ajdn.onrender.com wss://server-ajdn.onrender.com
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Permissions-Policy: camera=(), microphone=(), geolocation=(self)
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

If the API hostname changes, update both `REACT_APP_BASE_URL` and the CSP `connect-src` directive. Verify maps, charts, fonts, and API/WebSocket connections after applying the policy.

## Session behavior

The backend JWT is stored in the `HttpOnly` `bonaa_session` cookie. The browser receives no JWT in the login JSON response. A separate nonsecret frontend marker preserves existing UI checks; it cannot authenticate a request. Password changes, password resets, and logout increment the user's token version, invalidating all older sessions. Cookie-authenticated writes require a trusted `Origin`; WebSocket upgrades also reject unknown browser origins.

The first deploy of token-version enforcement intentionally expires sessions created by older code. Users must sign in again.

## Scaling notes

Rate-limit counters are stored in MongoDB with an expiry index so they are shared across backend instances and survive restarts. This is a practical MVP choice without adding Redis, but it adds a database operation to rate-limited requests. If API volume grows, move the limiter store to managed Redis/Key Value and benchmark database indexes and connection-pool sizing.

Render free web services run one instance and spin down after 15 minutes idle. That is fine for demos, but introduces cold starts and cannot provide multi-instance availability. A paid always-on service is needed for consistent response time and horizontal scaling.
