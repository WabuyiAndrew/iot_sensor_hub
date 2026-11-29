# Data model overview

This is a conceptual guide to the Mongoose models in `server/models/`, not a complete schema contract. MongoDB documents and external upstream responses can contain additional fields. See each model file for exact constraints, defaults, indexes, and hooks.

## Main entities

| Entity / collection | Purpose | Key relationships and notable fields |
| --- | --- | --- |
| `User` / `users` | Login identity, role, account state, profile, preferences | Unique username and email; role (`user`, `technician`, `admin`); `tokenVersion` for revocation; lockout fields are hidden by default. |
| `Device` | Device registry and assignment | Unique uppercase serial number; type, status, assigned user, tank reference, location, coordinates, parameters, battery, last seen, and `dataSource` (`native` or `external_api`). Native device credentials are stored only as `ingestKeyHash`. |
| `TankType` | Physical/operational tank configuration | Unique name; shape, orientation, dimensions, capacity, material and alert-related configuration; drives calculated volume. |
| `SensorData` | Canonical platform sensor readings | Device reference, timestamp, sensor type, `source` (`native_device` or `external_api`), optional raw payload, normalized metrics such as temperature, humidity, level, battery, and signal, plus a unique sparse `ingestionKey` for retry-safe writes. |
| `TankVolumeHistory` / `tank_volume_history` | Calculated or manually adjusted tank readings | Tank/device references; raw reading, actual level, liters, cubic meters, fill percentage, quality, processing metadata, and a configuration snapshot. |
| `Alert` / `alerts` | Alert event and resolution state | Device and optional user references; type, severity, active/acknowledged/resolved status, timestamps, notes, and alert data. |
| `AlertThreshold` | Per-parameter warning/critical levels | Unique parameter; warning/critical values, activation, and creator/updater references. Model validation requires at least one threshold and warning below critical when both exist. |
| `Analytics` | Processed analytics snapshots | Device reference, device type, metrics, timestamp, data quality, and optional source `SensorData` reference for retry-safe processing. |
| `Blog` | Public/editorial content | Title/slug, author, category, excerpt/content, publication/featured flags, tags, view count, metadata. |

## Data lineage and caveats

Native readings are written directly to MongoDB by the first-party ingestion routes. External API devices are mirrored into the same collection by the scheduler, while some analytics/status operations can still query the upstream service. Inspect the route/controller and response `source` field when tracing a specific view. The frontend should depend on the platform's Express contract rather than the external provider's API.

Historical charts use `/api/sensor/historical-range` for both sources. Buckets are timestamped in UTC and expose per-metric average/min/max/last/count; a missing reading stays missing and is never filled with zero. External devices use a bounded paginated backfill, reported through `coverageComplete` and `truncated`. Current value cards use the latest reading, not historical averages. `Device.lastSeen` represents observed telemetry reception, while `lastStatusCheck` represents an external status poll.

The tank volume history schema captures a snapshot of tank configuration so historical values retain calculation context. The platform should not be treated as a calibrated measurement instrument without field validation of sensor conversion, geometry, units, and data quality.

## Retention and deletion

The ingestion scheduler includes cleanup behavior and `DATA_RETENTION_DAYS` is referenced in the scheduler. Verify the deployed scheduler configuration and actual retention execution before making retention promises. No backup or restore guarantee is defined by the application schema; that belongs to the MongoDB service configuration and operational process.
