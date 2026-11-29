const SensorData = require("../models/SensorData")
const sensorDataService = require("./sensorDataService")

const VALID_GROUPS = new Set(["hour", "day", "week", "month"])

const floorToBucket = (input, groupBy) => {
  const date = new Date(input)
  date.setUTCMilliseconds(0)
  if (groupBy === "hour") {
    date.setUTCMinutes(0, 0, 0)
  } else {
    date.setUTCHours(0, 0, 0, 0)
    if (groupBy === "week") date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
    if (groupBy === "month") date.setUTCDate(1)
  }
  return date
}

const advanceBucket = (date, groupBy) => {
  const next = new Date(date)
  if (groupBy === "hour") next.setUTCHours(next.getUTCHours() + 1)
  else if (groupBy === "day") next.setUTCDate(next.getUTCDate() + 1)
  else if (groupBy === "week") next.setUTCDate(next.getUTCDate() + 7)
  else next.setUTCMonth(next.getUTCMonth() + 1)
  return next
}

const round = (value) => Number(value.toFixed(6))

const parseRange = (from, to) => {
  const start = new Date(from)
  const end = new Date(to)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return null

  // Date-only API parameters include the complete end calendar day in UTC.
  const endExclusive = new Date(end)
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(to))) endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  else endExclusive.setTime(endExclusive.getTime() + 1)
  return { start, end, endExclusive }
}

const getHistoricalTelemetry = async (device, { from, to, groupBy = "day" }) => {
  const normalizedGroup = String(groupBy).toLowerCase()
  if (!VALID_GROUPS.has(normalizedGroup)) throw new Error("groupBy must be hour, day, week, or month")
  const range = parseRange(from, to)
  if (!range) throw new Error("Invalid date range")

  // History reads always use the platform database. External backfill belongs
  // to the scheduled ingestion worker, never to a user request.
  const readings = SensorData.find({
    deviceId: device._id,
    timestamp: { $gte: range.start, $lt: range.endExclusive },
  })
    .select("timestamp data temperature humidity atmospheric_pressure wind_speed wind_direction rainfall total_solar_radiation pm2_5 pm10 co2 noise level ultrasonic_liquid_level pressure_level liquid_level_raw battery_level signal_strength signal_rssi_dbm signal_rssi_raw error_code")
    .sort({ timestamp: 1 })
    .lean()
    .maxTimeMS(30000)
    .cursor({ batchSize: 1000 })

  const buckets = new Map()
  const totals = new Map()
  let readingsProcessed = 0
  for await (const reading of readings) {
    readingsProcessed += 1
    const timestamp = new Date(reading.timestamp)
    const bucketStart = floorToBucket(timestamp, normalizedGroup)
    const key = bucketStart.toISOString()
    if (!buckets.has(key)) buckets.set(key, { timestamp: key, sampleCount: 0, firstSampleAt: timestamp, lastSampleAt: timestamp, metrics: {} })
    const bucket = buckets.get(key)
    bucket.sampleCount += 1
    bucket.lastSampleAt = timestamp

    for (const [metric, value] of Object.entries(sensorDataService.extractReadings(reading))) {
      if (!Number.isFinite(value)) continue
      const metricStats = bucket.metrics[metric] || { count: 0, sum: 0, min: value, max: value, last: value }
      metricStats.count += 1
      metricStats.sum += value
      metricStats.min = Math.min(metricStats.min, value)
      metricStats.max = Math.max(metricStats.max, value)
      metricStats.last = value
      bucket.metrics[metric] = metricStats

      const total = totals.get(metric) || { count: 0, sum: 0, min: value, max: value, last: value }
      total.count += 1
      total.sum += value
      total.min = Math.min(total.min, value)
      total.max = Math.max(total.max, value)
      total.last = value
      totals.set(metric, total)
    }
  }

  const points = []
  let bucketLimitReached = false
  for (let cursor = floorToBucket(range.start, normalizedGroup); cursor < range.endExclusive; cursor = advanceBucket(cursor, normalizedGroup)) {
    const timestamp = cursor.toISOString()
    const bucket = buckets.get(timestamp)
    points.push(bucket ? {
      timestamp,
      sampleCount: bucket.sampleCount,
      firstSampleAt: bucket.firstSampleAt.toISOString(),
      lastSampleAt: bucket.lastSampleAt.toISOString(),
      values: Object.fromEntries(Object.entries(bucket.metrics).map(([metric, stats]) => [metric, {
        average: round(stats.sum / stats.count),
        min: stats.min,
        max: stats.max,
        last: stats.last,
        count: stats.count,
      }])),
    } : { timestamp, sampleCount: 0, values: {} })
    if (points.length >= 10000) {
      bucketLimitReached = advanceBucket(cursor, normalizedGroup) < range.endExclusive
      break
    }
  }

  const summary = Object.fromEntries([...totals.entries()].map(([metric, stats]) => [metric, {
    average: round(stats.sum / stats.count),
    min: stats.min,
    max: stats.max,
    last: stats.last,
    count: stats.count,
  }]))

  return {
    points,
    summary,
    source: device.dataSource === "native" ? "native_database" : "external_api_mirror",
    coverageComplete: device.dataSource === "native" ? true : null,
    pagesScanned: 0,
    readingsProcessed,
    truncated: bucketLimitReached,
  }
}

module.exports = { getHistoricalTelemetry, parseRange }
