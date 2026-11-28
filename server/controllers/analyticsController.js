const { ErrorResponse } = require("../utils/errorResponse")
const asyncHandler = require("../middleware/asyncHandler")
const Device = require("../models/Device")
const { getHistoricalTelemetry, parseRange } = require("../services/historicalTelemetryService")
const VALID_GROUPS = new Set(["hour", "day", "week", "month"])

const ensureDeviceAccess = async (req, device) => {
  if (req.user?.role === "admin") return true
  if (!device || !req.user?._id) return false
  return String(device.assignedToUser) === String(req.user._id)
}

const sendPlatformRange = async (req, res, next, device, from, to, groupBy) => {
  const range = parseRange(from, to)
  if (!range) return next(new ErrorResponse("Invalid date range. Use YYYY-MM-DD dates with from on or before to.", 400))
  const result = await getHistoricalTelemetry(device, { from, to, groupBy })
  return res.status(200).json({
    success: true,
    deviceType: device.type,
    deviceNumber: device.serialNumber,
    from: range.start.toISOString(),
    to: range.end.toISOString(),
    groupBy,
    points: result.points,
    summary: result.summary,
    source: result.source,
    coverageComplete: result.coverageComplete,
    pagesScanned: result.pagesScanned,
    truncated: result.truncated,
  })
}

/**
 * @desc Legacy route aliases use the same platform-owned bucket contract for
 *       native and externally mirrored devices.
 */
exports.getAnalyticSensorData = asyncHandler(async (req, res, next) => {
  const { deviceNumber, startDate } = req.query
  if (!deviceNumber || !startDate) return next(new ErrorResponse("Missing required parameters: deviceNumber, startDate", 400))
  return exports.getHistoricalAnalytics(req, res, next)
})

exports.getHistoricalAnalytics = asyncHandler(async (req, res, next) => {
  const { deviceNumber, period = "daily", startDate } = req.query
  if (!deviceNumber || !startDate) return next(new ErrorResponse("Missing required parameters: deviceNumber, startDate", 400))
  const normalizedPeriod = String(period).toLowerCase()
  if (!["daily", "weekly", "monthly"].includes(normalizedPeriod)) {
    return next(new ErrorResponse("Invalid period. Use daily, weekly, or monthly.", 400))
  }
  const device = await Device.findOne({ serialNumber: String(deviceNumber || "").trim().toUpperCase() })
  if (!device) return next(new ErrorResponse("Device not found", 404))
  if (!(await ensureDeviceAccess(req, device))) return next(new ErrorResponse("Device access denied", 403))

  const start = new Date(startDate)
  if (Number.isNaN(start.getTime())) return next(new ErrorResponse("Invalid startDate. Use an ISO date.", 400))

  const from = start.toISOString().slice(0, 10)
  const to = new Date().toISOString().slice(0, 10)
  const groupBy = normalizedPeriod === "daily" ? "hour" : "day"
  return sendPlatformRange(req, res, next, device, from, to, groupBy)
})

/**
 * @route GET /api/sensor/historical-range?deviceType=...&deviceNumber=...&from=...&to=...&groupBy=...
 * @desc Returns time-bucketed metrics with real bucket times and sample counts.
 */
exports.getHistoricalRange = asyncHandler(async (req, res, next) => {
  const { deviceNumber, from, to, groupBy = "day" } = req.query
  if (!deviceNumber) return next(new ErrorResponse("Missing required parameter: deviceNumber", 400))
  if (!from || !to) return next(new ErrorResponse("Missing required parameters: from and to dates", 400))
  const normalizedGroup = String(groupBy).toLowerCase()
  if (!VALID_GROUPS.has(normalizedGroup)) return next(new ErrorResponse("Invalid groupBy. Use hour, day, week, or month.", 400))
  const range = parseRange(from, to)
  if (!range) return next(new ErrorResponse("Invalid date range. Use YYYY-MM-DD dates with from on or before to.", 400))
  const device = await Device.findOne({ serialNumber: String(deviceNumber).trim().toUpperCase() })
  if (!device) return next(new ErrorResponse("Device not found", 404))
  if (!(await ensureDeviceAccess(req, device))) return next(new ErrorResponse("Device access denied", 403))
  if (!device.isActive) return next(new ErrorResponse("Device is disabled", 403))

  const result = await getHistoricalTelemetry(device, { from, to, groupBy: normalizedGroup })
  return res.status(200).json({
    success: true,
    deviceType: device.type,
    deviceNumber: device.serialNumber,
    from: range.start.toISOString(),
    to: range.end.toISOString(),
    groupBy: normalizedGroup,
    points: result.points,
    summary: result.summary,
    source: result.source,
    coverageComplete: result.coverageComplete,
    pagesScanned: result.pagesScanned,
    truncated: result.truncated,
  })
})
