const { ErrorResponse } = require("../utils/errorResponse")
const SensorData = require("../models/SensorData")

const FIELD_ALIASES = {
  atmPressure: "atmospheric_pressure",
  atmosphericPressure: "atmospheric_pressure",
  windSpeed: "wind_speed",
  windDir: "wind_direction",
  totalSolarRadiation: "total_solar_radiation",
  pm25: "pm2_5",
  signalStrength: "signal_strength",
  signal_rssi_dbm: "signal_strength",
  batteryLevel: "battery_level",
  errorCode: "error_code",
}

const NUMERIC_FIELDS = new Set([
  "temperature", "humidity", "atmospheric_pressure", "wind_speed", "wind_direction",
  "rainfall", "total_solar_radiation", "pm2_5", "pm10", "co2", "noise", "level",
  "ultrasonic_liquid_level", "pressure_level", "liquid_level_raw", "signal_strength",
  "signal_rssi_dbm", "signal_rssi_raw", "battery_level", "error_code", "version",
])

const parseReadingValue = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string") return null
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)/)
  return match ? Number(match[1]) : null
}

const extractReadings = (record = {}) => {
  const source = record.data && typeof record.data === "object" && !Array.isArray(record.data)
    ? { ...record, ...record.data }
    : record
  const readings = {}

  for (const [externalName, value] of Object.entries(source)) {
    const field = FIELD_ALIASES[externalName] || externalName
    if (!NUMERIC_FIELDS.has(field)) continue
    const parsed = parseReadingValue(value)
    if (parsed !== null) readings[field] = parsed
  }

  return readings
}

const normalizeExternalRecord = (record, deviceId, deviceNumber) => {
  const timestamp = new Date(record.dateCreated || record.timestamp)
  if (Number.isNaN(timestamp.getTime())) {
    throw new ErrorResponse("Sensor record has an invalid timestamp", 422, "INVALID_SENSOR_TIMESTAMP")
  }

  const normalizedSerial = String(deviceNumber || record.deviceNumber || "").trim().toUpperCase()
  return {
    deviceId,
    sensorId: normalizedSerial,
    ingestionKey: record.id != null
      ? `external:${record.id}`
      : `external:${normalizedSerial}:${timestamp.toISOString()}`,
    sensorType: record.deviceType || record.sensorType || "unknown",
    timestamp,
    source: "external_api",
    ...(record.data && typeof record.data === "object" ? { data: record.data } : {}),
    ...extractReadings(record),
  }
}

const normalizeStoredReading = (record, device = {}) => {
  const timestamp = new Date(record.timestamp || record.dateCreated)
  const readings = extractReadings(record)
  return {
    deviceNumber: record.sensorId || record.deviceNumber || device.serialNumber || null,
    deviceType: record.sensorType || record.deviceType || device.type || "unknown",
    timestamp: Number.isNaN(timestamp.getTime()) ? null : timestamp.toISOString(),
    values: readings,
    ...readings,
    source: record.source || "local_database",
  }
}

const getLatestForDevice = async (device) => {
  const localRecord = await SensorData.findOne({ deviceId: device._id })
    .sort({ timestamp: -1 })
    .lean()

  return localRecord ? normalizeStoredReading(localRecord, device) : null
}

const getLatestForDevices = async (devices = []) => {
  if (devices.length === 0) return []
  const records = await SensorData.aggregate([
    { $match: { deviceId: { $in: devices.map((device) => device._id) } } },
    { $sort: { deviceId: 1, timestamp: -1 } },
    { $group: { _id: "$deviceId", reading: { $first: "$$ROOT" } } },
  ]).option({ maxTimeMS: 15000 })
  const readingsByDevice = new Map(records.map(({ _id, reading }) => [String(_id), reading]))
  return devices.map((device) => {
    const reading = readingsByDevice.get(String(device._id))
    return reading ? normalizeStoredReading(reading, device) : null
  })
}

module.exports = {
  FIELD_ALIASES,
  NUMERIC_FIELDS,
  parseReadingValue,
  extractReadings,
  normalizeExternalRecord,
  normalizeStoredReading,
  getLatestForDevice,
  getLatestForDevices,
}
