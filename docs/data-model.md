# Data model overview

This is a conceptual guide to the Mongoose models in `server/models/`, not a complete schema contract. MongoDB documents and external upstream responses can contain additional fields. See each model file for exact constraints, defaults, indexes, and hooks.

## Main entities

| Entity / collection | Purpose | Key relationships and notable fields |
| --- | --- | --- |
| `User` / `users` | Login identity, role, account state, profile, preferences | Unique username and email; role (`user`, `technician`, `admin`); `tokenVersion` for revocation; lockout fields are hidden by default. |
| `Device` | Device registry and assignment | Unique uppercase serial number; type, status, assigned user, tank reference, location, coordinates, parameters, battery, last seen. |
| `TankType` | Physical/operational tank configuration | Unique name; shape, orientation, dimensions, capacity, material and alert-related configuration; drives calculated volume. |
| `SensorData` | Locally modeled sensor records | Device reference, timestamp, sensor type, raw payload and normalized metrics such as temperature, humidity, level, battery, and signal. |
| `TankVolumeHistory` / `tank_volume_history` | Calculated or manually adjusted tank readings | Tank/device references; raw reading, actual level, liters, cubic meters, fill percentage, quality, processing metadata, and a configuration snapshot. |
| `Alert` / `alerts` | Alert event and resolution state | Device and optional user references; type, severity, active/acknowledged/resolved status, timestamps, notes, and alert data. |
| `AlertThreshold` | Per-parameter warning/critical levels | Unique parameter; warning/critical values, activation, and creator/updater references. Model validation requires at least one threshold and warning below critical when both exist. |
| `Analytics` | Processed analytics snapshots | Device reference, device type, metrics, raw data, timestamp, and data quality. |
| `Blog` | Public/editorial content | Title/slug, author, category, excerpt/content, publication/featured flags, tags, view count, metadata. |

## Data lineage and caveats

Several controllers obtain status, analytics, and sensor records from a hard-coded external service in `server/services/externalApiService.js`. Other code paths write local MongoDB records and run tank volume processing. Do not assume every chart or API response comes from MongoDB; inspect the route/controller source and response `source` field where present.

The tank volume history schema captures a snapshot of tank configuration so historical values retain calculation context. The platform should not be treated as a calibrated measurement instrument without field validation of sensor conversion, geometry, units, and data quality.

## Retention and deletion

The ingestion scheduler includes cleanup behavior and `DATA_RETENTION_DAYS` is referenced in the scheduler. Verify the deployed scheduler configuration and actual retention execution before making retention promises. No backup or restore guarantee is defined by the application schema; that belongs to the MongoDB service configuration and operational process.
