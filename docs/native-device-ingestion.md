# Native device ingestion

The platform now has a first-party ingestion path. Native readings are stored in the same `SensorData` collection used by the dashboard and are broadcast through the existing authenticated WebSocket change stream. The frontend continues to call the platform's Express APIs.

## Register a device

In **Devices**, select **Direct device connection** and create the device with its exact serial/device number and sensor type. The platform shows a randomly generated per-device key once. Store it in the device's protected configuration; the database stores only its SHA-256 hash. Admins can rotate the key from the edit dialog.

## Structured sensor payloads

Send readings to `POST /api/ingest/readings` over HTTPS:

```http
Authorization: Device <per-device-key>
Content-Type: application/json
```

```json
{
  "deviceNumber": "16098522754E",
  "timestamp": "2026-11-28T07:00:00Z",
  "readings": {
    "level": 2.97
  }
}
```

The timestamp is the measurement time; omit it only when the device cannot provide one. Measurements may be numeric values or numeric strings with units. Repeated device/timestamp pairs are acknowledged as duplicates.

Successful responses include the stored reading ID, normalized device number/type, timestamp, and accepted readings. A retry with the same device and timestamp returns a successful duplicate acknowledgement instead of inserting a second record. Use UTC ISO-8601 timestamps where possible. The platform records the receive time separately on the device as `lastSeen`.

## Existing TCP sensor frames

The TCP daemon decodes the current `FEDC` frame format and forwards it to `POST /api/ingest/raw-hex`. The device must already exist with **Direct device connection** selected. This route does not auto-register unknown serial numbers.

Configure the same high-entropy `DEVICE_INGEST_GATEWAY_KEY` in the Express environment and the daemon environment. The daemon sends it as `Authorization: Gateway <key>`. Keep the TCP listener on a trusted network or VPN; expose the Express API over HTTPS. Rotating this gateway key requires updating the daemon configuration too.

Generate a gateway key with `openssl rand -hex 32`, then set that value as `DEVICE_INGEST_GATEWAY_KEY` in both environments before starting the services. The per-device key used by `/readings` is separate and is issued by the platform when you register a native device.

The raw-frame adapter supports the existing `FEDC` protocol. Other hardware protocols should use structured readings or receive their own decoder that writes the same canonical model.

The daemon waits for the backend's response before acknowledging a TCP frame to the sender. If the backend is unavailable or rejects the frame, the daemon reports forwarding failure so the sender can retry according to its own retry policy.

## External demo source

Devices with `dataSource: external_api` continue to be mirrored by the existing scheduler. Native devices are excluded from external status synchronization and external raw-data ingestion. Both sources therefore feed the platform-owned reading store, while the dashboard reads from the same Express contract.

An existing external API device cannot currently be switched to native mode through the UI; the device source is fixed after creation. Do not try to create a second device with the same serial number. Migrating an existing registry record requires a controlled database migration or a future admin migration workflow. Preserve historical readings and verify native ingestion before retiring the upstream configuration. Historical external readings remain tagged with their source in the shared store.
