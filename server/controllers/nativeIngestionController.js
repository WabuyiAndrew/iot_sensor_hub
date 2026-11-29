const asyncHandler = require("../middleware/asyncHandler")
const SensorData = require("../models/SensorData")
const Device = require("../models/Device")
const { FIELD_ALIASES, NUMERIC_FIELDS, parseReadingValue } = require("../services/sensorDataService")

const ingestReading = asyncHandler(async (req, res) => {
  const device = req.ingestDevice
  const { deviceNumber, timestamp: suppliedTimestamp, readings, data } = req.body || {}
  if (deviceNumber && String(deviceNumber).trim().toUpperCase() !== device.serialNumber) {
    return res.status(403).json({ success: false, message: "Device number does not match these credentials" })
  }

  const timestamp = suppliedTimestamp ? new Date(suppliedTimestamp) : new Date()
  if (Number.isNaN(timestamp.getTime())) return res.status(400).json({ success: false, message: "A valid timestamp is required" })
  if (timestamp.getTime() > Date.now() + 5 * 60 * 1000) return res.status(400).json({ success: false, message: "Reading timestamp cannot be in the future" })

  const measurementPayload = readings || data
  if (!measurementPayload || typeof measurementPayload !== "object" || Array.isArray(measurementPayload)) {
    return res.status(400).json({ success: false, message: "Provide sensor measurements in a readings object" })
  }

  const measurements = {}
  for (const [name, value] of Object.entries(measurementPayload)) {
    const canonicalName = FIELD_ALIASES[name] || name
    if (!/^[a-z][a-z\d_]{0,63}$/i.test(canonicalName)) continue
    const parsed = parseReadingValue(value)
    if (parsed === null) continue
    if (NUMERIC_FIELDS.has(canonicalName) || !Object.prototype.hasOwnProperty.call(measurements, canonicalName)) {
      measurements[canonicalName] = parsed
    }
  }
  if (["Level1", "Level2"].includes(device.type) && measurements.level == null) {
    measurements.level = measurements.liquid_level_raw ?? measurements.ultrasonic_liquid_level ?? measurements.pressure_level
  }
  if (!Object.keys(measurements).length) return res.status(400).json({ success: false, message: "No numeric sensor measurements were provided" })

  const ingestionKey = `native:${device._id}:${timestamp.toISOString()}`
  let reading
  let duplicate = false
  try {
    reading = await SensorData.create({
      deviceId: device._id,
      sensorId: device.serialNumber,
      ingestionKey,
      sensorType: device.type,
      timestamp,
      source: "native_device",
      data: measurements,
      ...measurements,
    })
  } catch (error) {
    if (error.code !== 11000) throw error
    duplicate = true
    reading = await SensorData.findOne({ ingestionKey }).select("_id timestamp").lean()
    if (!reading) throw error
  }

  if (!duplicate) {
    await Device.updateOne(
      { _id: device._id },
      { $set: { lastSeen: new Date(), status: device.status === "maintenance" ? "maintenance" : "online" } },
    )
    setImmediate(() => {
      require("../services/sensorDataProcessor").processSensorData(reading.toObject(), device).catch((error) => {
        console.error("Native reading alert processing failed:", error.message)
      })
    })
  }

  res.status(duplicate ? 200 : 201).json({
    success: true,
    duplicate,
    readingId: reading._id,
    deviceNumber: device.serialNumber,
    deviceType: device.type,
    timestamp: timestamp.toISOString(),
    readings: measurements,
  })
})

module.exports = { ingestReading }
