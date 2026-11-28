const asyncHandler = require("../middleware/asyncHandler")
const { ErrorResponse } = require("../utils/errorResponse")
const externalApiService = require("../services/externalApiService")
const Device = require("../models/Device")

const ensureDeviceAccess = async (req, deviceNumber) => {
  if (req.user?.role === "admin") return true
  return Boolean(deviceNumber && await Device.exists({ serialNumber: deviceNumber, assignedToUser: req.user?._id }))
}

exports.getDeviceStatus = asyncHandler(async (req, res, next) => {
  const devices = String(req.query.devices || "").split(",").map((value) => value.trim()).filter(Boolean)
  if (!devices.length) return next(new ErrorResponse("Devices parameter is required", 400, "MISSING_DEVICES"))
  if (req.user?.role !== "admin") {
    const allowed = await Device.find({ serialNumber: { $in: devices }, assignedToUser: req.user?._id }).distinct("serialNumber")
    if (allowed.length !== devices.length) return next(new ErrorResponse("Device access denied", 403))
  }
  const result = await externalApiService.getDeviceStatus(devices)
  res.status(200).json({ success: true, data: result.data, source: "external_api", timestamp: result.timestamp })
})

exports.getAnalyticsData = asyncHandler(async (req, res, next) => {
  const { startDate, period = "MONTHLY", deviceType, deviceNumber } = req.query
  if (!startDate || !deviceType) return next(new ErrorResponse("startDate and deviceType are required", 400, "VALIDATION_ERROR"))
  if (!(await ensureDeviceAccess(req, deviceNumber))) return next(new ErrorResponse("Device access denied", 403))
  const result = await externalApiService.getAnalyticsData({ startDate, period: String(period).toUpperCase(), deviceType, deviceNumber })
  res.status(200).json({ success: true, data: result.data, source: "external_api", timestamp: result.timestamp })
})

exports.getRawSensorData = asyncHandler(async (req, res, next) => {
  const page = Number.parseInt(req.query.page ?? "0", 10)
  const size = Number.parseInt(req.query.size ?? "10", 10)
  const { deviceNumber, deviceType } = req.query
  if (!Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 100) return next(new ErrorResponse("Invalid pagination parameters", 400, "INVALID_PAGINATION"))
  if (deviceNumber && !(await ensureDeviceAccess(req, deviceNumber))) return next(new ErrorResponse("Device access denied", 403))
  const result = await externalApiService.getSensorData({ page, size })
  const rows = Array.isArray(result.data?.content) ? result.data.content : []
  const content = rows.filter((row) => (!deviceNumber || row.deviceNumber === deviceNumber) && (!deviceType || row.deviceType === deviceType))
  res.status(200).json({ success: true, data: { ...result.data, content }, source: "external_api", timestamp: result.timestamp, pagination: result.pagination, filters: { deviceNumber: deviceNumber || null, deviceType: deviceType || null } })
})

exports.checkExternalApiHealth = asyncHandler(async (_req, res) => {
  try {
    const started = Date.now()
    await externalApiService.getSensorData({ page: 0, size: 1 })
    res.status(200).json({ success: true, externalApi: { status: "connected", responseTimeMs: Date.now() - started, baseUrl: externalApiService.baseURL, lastChecked: new Date().toISOString() } })
  } catch (_error) {
    res.status(503).json({ success: false, message: "The connected data service is temporarily unavailable.", externalApi: { status: "disconnected" } })
  }
})
