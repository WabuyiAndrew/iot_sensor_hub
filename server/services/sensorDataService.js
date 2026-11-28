const { ErrorResponse } = require("../utils/errorResponse")
const externalApiService = require("./externalApiService")
const SensorData = require("../models/SensorData")
const Device = require("../models/Device")
const rangeScanCache = new Map()
const latestScanCache = new Map()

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

  return {
    deviceId,
    sensorId: String(deviceNumber || record.deviceNumber || "").trim().toUpperCase(),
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

const getLatestForDevice = async (device, { externalFallback = device.dataSource !== "native" } = {}) => {
  const localRecord = await SensorData.findOne({ deviceId: device._id })
    .sort({ timestamp: -1 })
    .lean()

  const localReading = localRecord ? normalizeStoredReading(localRecord, device) : null
  const localAgeMs = localRecord ? Date.now() - new Date(localRecord.timestamp).getTime() : Infinity
  if (localReading && (!externalFallback || localAgeMs < 180000)) return localReading
  if (!externalFallback) return null

  const serial = String(device.serialNumber).trim().toUpperCase()
  const cachedScan = latestScanCache.get(serial)
  if (cachedScan && Date.now() - cachedScan.checkedAt < 60000) return localReading

  // The upstream feed is global and paginated. Search recent pages in bounded
  // batches, stopping once the scan reaches the newest locally stored record.
  let record = null
  try {
    record = await findLatestExternalRecord(device.serialNumber, localRecord?.timestamp)
  } catch (error) {
    if (localReading) return localReading
    throw error
  }
  latestScanCache.set(serial, { checkedAt: Date.now(), found: Boolean(record) })
  if (!record) return localReading

  const normalized = normalizeExternalRecord(record, device._id, device.serialNumber)
  const supportedTypes = Device.schema.path("type").enumValues
  if (normalized.sensorType !== "unknown" && supportedTypes.includes(normalized.sensorType)) {
    device.type = normalized.sensorType
    await Device.findByIdAndUpdate(device._id, { type: normalized.sensorType })
  }
  await SensorData.updateOne(
    { sensorId: normalized.sensorId, timestamp: normalized.timestamp },
    { $setOnInsert: normalized },
    { upsert: true },
  )

  return {
    ...normalizeStoredReading(normalized, device),
    source: "external_api",
  }
}

const getLatestForDevices = async (devices = []) => {
  if (devices.length === 0) return []
  const records = await SensorData.aggregate([
    { $match: { deviceId: { $in: devices.map((device) => device._id) } } },
    { $sort: { timestamp: -1 } },
    { $group: { _id: "$deviceId", reading: { $first: "$$ROOT" } } },
  ])
  const readingsByDevice = new Map(records.map(({ _id, reading }) => [String(_id), reading]))
  const externalDeviceIds = new Set()
  const externalDevices = devices.filter((device) => device.dataSource !== "native")
  if (externalDevices.some((device) => !readingsByDevice.has(String(device._id)))) {
    const page = await fetchExternalPage({ page: 0, size: 100 })
    const devicesBySerial = new Map(externalDevices.map((device) => [String(device.serialNumber).trim().toUpperCase(), device]))
    for (const externalRecord of page?.content || []) {
      const device = devicesBySerial.get(String(externalRecord.deviceNumber || "").trim().toUpperCase())
      if (!device || readingsByDevice.has(String(device._id))) continue
      const normalized = normalizeExternalRecord(externalRecord, device._id, device.serialNumber)
      readingsByDevice.set(String(device._id), normalized)
      externalDeviceIds.add(String(device._id))
      await SensorData.updateOne(
        { sensorId: normalized.sensorId, timestamp: normalized.timestamp },
        { $setOnInsert: normalized },
        { upsert: true },
      )
    }
  }
  return devices.map((device) => {
    const reading = readingsByDevice.get(String(device._id))
    return reading ? { ...normalizeStoredReading(reading, device), ...(externalDeviceIds.has(String(device._id)) ? { source: "external_api" } : {}) } : null
  })
}

const fetchExternalPage = async ({ page = 0, size = 100 } = {}) => {
  const result = await externalApiService.getSensorData({ page, size })
  return result.data
}

const findLatestExternalRecord = async (deviceNumber, localTimestamp, { maxPages = 25 } = {}) => {
  const serial = String(deviceNumber).trim().toUpperCase()
  const knownTimestamp = localTimestamp ? new Date(localTimestamp).getTime() : -Infinity

  for (let batchStart = 0; batchStart < maxPages; batchStart += 5) {
    const batchEnd = Math.min(batchStart + 5, maxPages)
    const pages = await Promise.all(Array.from(
      { length: batchEnd - batchStart },
      (_, offset) => fetchExternalPage({ page: batchStart + offset, size: 500 }),
    ))

    for (let offset = 0; offset < pages.length; offset += 1) {
      const page = pages[offset]
      const content = Array.isArray(page?.content) ? page.content : []
      if (!content.length) return null

      const match = content.find((item) => String(item.deviceNumber || "").trim().toUpperCase() === serial)
      if (match) {
        const matchedTimestamp = new Date(match.dateCreated || match.timestamp).getTime()
        if (!Number.isNaN(matchedTimestamp) && matchedTimestamp > knownTimestamp) return match
      }

      const oldestTimestamp = content.reduce((oldest, item) => {
        const timestamp = new Date(item.dateCreated || item.timestamp).getTime()
        return Number.isNaN(timestamp) ? oldest : Math.min(oldest, timestamp)
      }, Infinity)
      if (oldestTimestamp <= knownTimestamp || content.length < 500) return null
    }
  }

  return null
}

const backfillExternalRange = async (device, from, to, { maxPages = 25 } = {}) => {
  const cacheKey = `${device.serialNumber}:${from}:${to}`
  const cached = rangeScanCache.get(cacheKey)
  if (cached && Date.now() - cached.checkedAt < 10 * 60 * 1000) return cached.result
  const start = new Date(from)
  const end = new Date(to)
  end.setUTCDate(end.getUTCDate() + 1)
  const serial = String(device.serialNumber).trim().toUpperCase()
  const operations = []
  let pagesScanned = 0
  let coverageComplete = false
  for (let batchStart = 0; batchStart < maxPages && !coverageComplete; batchStart += 5) {
    const batchEnd = Math.min(batchStart + 5, maxPages)
    const pages = await Promise.all(Array.from({ length: batchEnd - batchStart }, (_, offset) => fetchExternalPage({ page: batchStart + offset, size: 500 })))
    for (let offset = 0; offset < pages.length; offset += 1) {
      const pageNumber = batchStart + offset
      const page = pages[offset]
      pagesScanned += 1
      const content = Array.isArray(page?.content) ? page.content : []
      if (!content.length) { coverageComplete = true; break }
      for (const record of content) {
        if (String(record.deviceNumber || "").trim().toUpperCase() !== serial) continue
        const timestamp = new Date(record.dateCreated || record.timestamp)
        if (Number.isNaN(timestamp.getTime()) || timestamp < start || timestamp >= end) continue
        const normalized = normalizeExternalRecord(record, device._id, device.serialNumber)
        operations.push({ updateOne: { filter: { sensorId: normalized.sensorId, timestamp: normalized.timestamp }, update: { $setOnInsert: normalized }, upsert: true } })
      }
      const oldest = content.reduce((value, record) => {
        const timestamp = new Date(record.dateCreated || record.timestamp)
        return Number.isNaN(timestamp.getTime()) ? value : !value || timestamp < value ? timestamp : value
      }, null)
      if (oldest && oldest < start) { coverageComplete = true; break }
      if (content.length < 500 || (page.totalPages && pageNumber + 1 >= page.totalPages)) { coverageComplete = true; break }
    }
  }
  if (operations.length) await SensorData.bulkWrite(operations, { ordered: false })
  const result = { pagesScanned, coverageComplete }
  rangeScanCache.set(cacheKey, { checkedAt: Date.now(), result })
  return result
}

module.exports = {
  FIELD_ALIASES,
  NUMERIC_FIELDS,
  parseReadingValue,
  extractReadings,
  normalizeExternalRecord,
  normalizeStoredReading,
  fetchExternalPage,
  backfillExternalRange,
  getLatestForDevice,
  getLatestForDevices,
}
