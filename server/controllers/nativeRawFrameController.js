const asyncHandler = require("../middleware/asyncHandler")
const SensorData = require("../models/SensorData")
const Device = require("../models/Device")
const { parseSensorHexString } = require("./sensorIngestionController")

const ingestRawFrame = asyncHandler(async (req, res) => {
  const { rawHexString, timestamp: suppliedTimestamp } = req.body || {}
  if (typeof rawHexString !== "string" || rawHexString.length < 32 || rawHexString.length > 2048 || !/^[0-9a-f\s:]+$/i.test(rawHexString)) {
    return res.status(400).json({ success: false, message: "A valid raw sensor frame is required" })
  }

  const parsed = parseSensorHexString(rawHexString, suppliedTimestamp)
  if (!parsed) return res.status(400).json({ success: false, message: "The sensor frame could not be decoded" })

  const device = await Device.findOne({ serialNumber: parsed.serialNumber, dataSource: "native" })
  if (!device) return res.status(404).json({ success: false, message: "Register this native device before sending readings" })
  if (!device.isActive) return res.status(403).json({ success: false, message: "This device is disabled" })

  const timestamp = new Date(parsed.timestamp)
  const existing = await SensorData.findOne({ deviceId: device._id, timestamp }).select("_id").lean()
  if (existing) return res.status(200).json({ success: true, duplicate: true, readingId: existing._id, timestamp: timestamp.toISOString() })

  const measurements = { ...parsed.parsedData }
  if (["Level1", "Level2"].includes(device.type) && measurements.level == null) {
    measurements.level = measurements.liquid_level_raw ?? measurements.ultrasonic_liquid_level ?? measurements.pressure_level
  }
  if (!Object.values(measurements).some((value) => typeof value === "number" && Number.isFinite(value))) {
    return res.status(400).json({ success: false, message: "The sensor frame contains no valid numeric measurements" })
  }

  const reading = await SensorData.create({
    deviceId: device._id,
    sensorId: device.serialNumber,
    sensorType: device.type,
    timestamp,
    source: "native_device",
    rawHexString: parsed.rawHexString,
    parsedData: parsed.parsedData,
    data: measurements,
    ...measurements,
  })

  await Device.updateOne(
    { _id: device._id },
    { $set: { lastSeen: new Date(), status: device.status === "maintenance" ? "maintenance" : "online" } },
  )
  setImmediate(() => {
    require("../services/sensorDataProcessor").processSensorData(reading.toObject(), device).catch((error) => {
      console.error("Native reading alert processing failed:", error.message)
    })
  })

  res.status(201).json({
    success: true,
    duplicate: false,
    readingId: reading._id,
    deviceNumber: device.serialNumber,
    deviceType: device.type,
    timestamp: timestamp.toISOString(),
    readings: measurements,
  })
})

module.exports = { ingestRawFrame }
