# Scalability status and deployment requirements

The application now has several foundations for growth, but this is not a claim that it is production-scale or has a known device-capacity limit. No throughput number is credible until the expected event rate, MongoDB tier, network, retention period, and load-test results are known.

## Changes in this release

- History and latest-reading API requests use the local MongoDB mirror. User requests no longer trigger scans of the upstream sensor feed.
- Historical telemetry iterates MongoDB's async cursor correctly; monitoring WebSocket requests now support cached 24-hour `system_stats`, with data errors returned in the format the frontend handles.
- History reads use the `(deviceId, timestamp)` index and a MongoDB cursor with bounded batches instead of materializing a fixed 20,000-row array in Node.js. The response still caps output at 10,000 time buckets.
- External ingestion watermark lookup is batched into one MongoDB aggregation rather than one query per device. Status updates are written with `bulkWrite`.
- Analytics processing uses a per-reading completion flag, bounded batches, and idempotent upserts instead of a single global timestamp watermark and one write per reading.
- Native and external inserts have stable ingestion keys. A unique sparse index makes retries safe across processes.
- Analytics processing uses a per-reading completion flag, bounded batches, and idempotent upserts instead of a single global timestamp watermark and one write per reading.
- Scheduled ingestion, status sync, liveness, cleanup, analytics processing, and summary jobs use MongoDB leases, so only one replica performs each scheduled task at a time.
- Device inventory endpoints support `page` and `limit`; the Devices screen uses pages of 50. Existing callers without pagination retain the legacy response for compatibility.
- MongoDB pool sizes are configurable per process with `MONGODB_MAX_POOL_SIZE`, `MONGODB_MIN_POOL_SIZE`, and `MONGODB_MAX_CONNECTING`.
- Raw sensor and analytics retention periods are configurable. `SENSOR_DATA_RETENTION_DAYS` currently defaults to 30 days; choose and configure an explicit retention/archive policy before operating a fleet that needs longer history.

## Required database setup

Before deploying, create the query and idempotency indexes using a database identity allowed to create indexes:

```powershell
cd server
npm run ensure-scalability-indexes
```

The script is repeatable. Run it against the same database configured by `DB_URL` (or `MONGODB_URI`). Plan index creation for a low-traffic window on large collections and confirm available disk space first. Do not remove existing indexes as part of this step.

Set MongoDB pool values based on the Atlas connection limit and the number of API/worker processes. The maximum possible connections are approximately `maxPoolSize × process count`, plus monitoring and other application connections. Increasing the per-process pool without this budget can overload the database.

## Remaining scale limits

1. **Upstream API contract:** its documented raw-data endpoint exposes a global page feed, not a per-device filter or stable continuation cursor. A background sync must search pages to find device watermarks. This limits reliable catch-up and makes a very large upstream dataset costly. A provider endpoint filtered by device and timestamp, or a stable cursor/change feed, is required for dependable large-scale mirroring. External history coverage therefore remains unknown (`coverageComplete: null`).
2. **History aggregation:** the API now streams matching readings to bound Node.js memory, but it still computes buckets in the API process. Very large ranges consume CPU proportional to readings scanned. The next step is database-side aggregation or maintained hourly/daily rollups with retention policies.
3. **Other inventory consumers:** pagination is available and used by the Devices page, while older dashboard/map clients may still request full lists. Migrate those consumers to paginated or purpose-built aggregate endpoints before fleets grow substantially.
4. **Durable processing:** some reading-triggered alert/volume work is launched in-process. A process crash can interrupt that work. A durable queue or Mongo-backed work collection with retry and dead-letter handling is needed before relying on high-volume asynchronous processing.
5. **Realtime fan-out:** WebSocket clients are held in process memory. MongoDB change streams can notify each replica of database changes, but there is no explicit cross-instance presence, per-tenant fan-out control, or load-tested connection capacity.
6. **Operational proof:** the repository has no configured load test or published SLOs for API p95 latency, ingestion lag, dropped readings, or recovery time. The multi-second request times previously observed must be re-measured after index deployment.

## Recommended production shape

- Run stateless Express API replicas behind a TLS-terminating load balancer.
- Run scheduled synchronization and heavier processing as a separately managed worker deployment. MongoDB leases protect the current jobs if the worker and API are temporarily co-located.
- Use direct device ingestion over HTTPS with per-device credentials; add a message broker when connection count or event rate exceeds the tested HTTP ingestion envelope.
- Use MongoDB replica-set backups and tested restore procedures. Move to time-series collections or a dedicated time-series store only after validating the query and retention model against real workload data.
- Measure ingest events/second, history query p50/p95, ingestion lag, DB pool wait, change-stream lag, and WebSocket connections during staged load tests before setting capacity targets.

## Important deployment caveat

The legacy full-list API response remains for compatibility. Any client that omits `page` and `limit` can still request an unbounded device list. The upstream integration also uses the provider's documented plain-HTTP base URL. These architectural constraints mean the platform is better prepared to scale, but it is not yet fully scale-ready for a large production fleet.
