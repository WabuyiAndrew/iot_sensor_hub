const { ErrorResponse } = require("../utils/errorResponse");
const asyncHandler = require("../middleware/asyncHandler");
const externalApiService = require("../services/externalApiService");
const Device = require("../models/Device");
const SensorData = require("../models/SensorData");
const sensorDataService = require("../services/sensorDataService");

const ensureDeviceAccess = async (req, deviceNumber) => {
  if (req.user?.role === "admin") return true
  if (!deviceNumber) return false
  return Boolean(await Device.exists({ serialNumber: deviceNumber, assignedToUser: req.user._id }))
}

/**
 * @desc Get analytic sensor data (alias for historical analytics)
 * @route GET /api/sensor/analytic-data
 */
exports.getAnalyticSensorData = asyncHandler(async (req, res, next) => {
  // The app-facing API uses deviceNumber; externalApiService maps it to deviceNo.
  const deviceType = req.query.deviceType;
  const deviceNumber = req.query.deviceNumber;
  const period = req.query.period || 'daily';

  // Add validation for the required startDate parameter
  if (!deviceType || !req.query.startDate) {
    return next(new ErrorResponse("Missing required parameters: deviceType, startDate", 400));
  }
  if (!(await ensureDeviceAccess(req, deviceNumber))) return next(new ErrorResponse("Device access denied", 403))

  // Pass these parameters to the main historical analytics handler
  req.query.deviceType = deviceType;
  req.query.deviceNumber = deviceNumber;
  req.query.period = period;

  return exports.getHistoricalAnalytics(req, res, next);
});


/**
 * @desc Get current period analytics by fetching from external API
 * @route GET /api/sensor/historical-analytics?deviceType=...&deviceNumber=...&period=...
 */
exports.getHistoricalAnalytics = asyncHandler(async (req, res, next) => {
  const { deviceType, deviceNumber, period = 'daily', startDate } = req.query;

  // Add validation for required parameters
  if (!deviceType || !startDate) {
    return next(new ErrorResponse("Missing required parameters: deviceType, startDate", 400));
  }
  if (!(await ensureDeviceAccess(req, deviceNumber))) return next(new ErrorResponse("Device access denied", 403))

  // Validate the date format
  const startDateObj = new Date(startDate);
  if (isNaN(startDateObj.getTime())) {
    return next(new ErrorResponse("Invalid date format for startDate. Use ISO 8601 format.", 400));
  }

  const validPeriods = ['daily', 'weekly', 'monthly'];
  if (!validPeriods.includes(period.toLowerCase())) {
    return next(new ErrorResponse("Invalid period. Use 'daily', 'weekly', or 'monthly'.", 400));
  }

  // Define the options for the external API call
  const apiOptions = {
    startDate: startDateObj.toISOString().split('T')[0],
    deviceType,
    deviceNumber,
    period: period.toUpperCase(),
  };

  // Fetch pre-aggregated data from the external API based on the period
  const externalData = await externalApiService.getAnalyticsData(apiOptions);

  if (!externalData || !externalData.data || Object.keys(externalData.data).length === 0) {
    return next(new ErrorResponse(`No data found for the ${period} period.`, 404));
  }

  res.status(200).json({
    success: true,
    deviceType,
    deviceNumber,
    period,
    data: externalData.data.analytics.periodic,
    summary: externalData.data.analytics.overall,
    source: "external_api"
  });
});

/**
 * @desc Get historical data with date range support by fetching from external API
 * @route GET /api/sensor/historical-range?deviceType=...&deviceNumber=...&from=...&to=...&groupBy=...
 */
exports.getHistoricalRange = asyncHandler(async (req, res, next) => {
  const { deviceType, deviceNumber, from, to, groupBy = 'day' } = req.query;

  if (!deviceType) {
    return next(new ErrorResponse("Missing required parameter: deviceType", 400));
  }
  if (!["day", "week", "month"].includes(String(groupBy).toLowerCase())) return next(new ErrorResponse("Invalid groupBy parameter. Use day, week, or month.", 400));
  if (!(await ensureDeviceAccess(req, deviceNumber))) return next(new ErrorResponse("Device access denied", 403))
  
  if (!from || !to) {
    return next(new ErrorResponse("Missing required parameters: from and to dates", 400));
  }

  const startDate = new Date(from);
  const endDate = new Date(to);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return next(new ErrorResponse("Invalid date format. Use ISO 8601 format.", 400));
  }

  if (startDate > endDate) return next(new ErrorResponse("from must be on or before to", 400));

  // Raw readings are the only source that can honor both ends of a custom range.
  // The upstream analytics contract accepts startDate + period, but no endDate.
  const device = await Device.findOne({ serialNumber: deviceNumber });
  if (!device) return next(new ErrorResponse("Device not found", 404));
  const startInclusive = new Date(from);
  const endExclusive = new Date(to);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
  const rangeFilter = {
    deviceId: device._id,
    timestamp: { $gte: startInclusive, $lt: endExclusive },
  };
  const existingCount = await SensorData.countDocuments(rangeFilter);
  // Skip the slow global upstream scan when this interval is already mirrored locally.
  const backfill = existingCount || device.dataSource === "native"
    ? { pagesScanned: 0, coverageComplete: device.dataSource === "native" ? true : null }
    : await sensorDataService.backfillExternalRange(device, from, to);
  const readings = await SensorData.find(rangeFilter).sort({ timestamp: 1 }).limit(10000).lean();
  const parameter = deviceType.toLowerCase().startsWith("level") ? "level" : null;
  const values = readings.map((reading) => parameter ? reading[parameter] : null).filter((value) => Number.isFinite(value));
  const responseSource = device.dataSource === "native" ? "native_database" : "external_api_mirror";
  if (!readings.length) return res.status(200).json({ success: true, deviceType, deviceNumber, groupBy, data: { levels: [] }, summary: null, points: [], source: responseSource, coverageComplete: backfill.coverageComplete });
  const points = readings.filter((reading) => parameter ? Number.isFinite(reading[parameter]) : Number.isFinite(reading.temperature)).map((reading) => ({ timestamp: reading.timestamp, value: parameter ? reading[parameter] : reading.temperature, deviceType: reading.sensorType }));
  const summary = values.length ? { maxLevel: Math.max(...values), minLevel: Math.min(...values), avgLevel: values.reduce((sum, value) => sum + value, 0) / values.length } : null;
  return res.status(200).json({ success: true, deviceType, deviceNumber, groupBy, data: { levels: points.map((point) => point.value) }, summary, points, source: responseSource, coverageComplete: backfill.coverageComplete });
});
