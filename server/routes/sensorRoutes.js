const express = require("express")
const router = express.Router()
const asyncHandler = require("../middleware/asyncHandler")
const { userAuthMiddleware, authorizeRoles } = require("../middleware/AuthMiddleware")
const { ErrorResponse } = require("../utils/errorResponse")
const {
  startIngestionScheduler,
  stopIngestionScheduler,
  getSchedulerStatus,
  fetchAndDistributeRawData,
  cleanupOldData,
} = require("../tasks/ingestionScheduler")

const {
  getRawSensorDataPaginated,
  getSensorDataById,
  getSensorDataByDeviceNumberAndParameter,
  cleanupOldSensorData,
  getLatestAnalyticsData,
} = require("../controllers/sensorDataController")

const {
  getAnalyticSensorData,
  getHistoricalAnalytics,
  getHistoricalRange,
} = require("../controllers/analyticsController")

const { clearThresholdCache, getCachedThresholds, loadThresholds } = require("../services/alertGenerator")

// --- Public health endpoint ---

router.get(
  "/health",
  asyncHandler(async (req, res) => {
    res.status(200).json({
      success: true,
      message: "Sensor API proxy is healthy",
      timestamp: new Date().toISOString(),
      source: "external_api_proxy",
    })
  }),
)

// --- Authenticated routes ---
router.use(userAuthMiddleware)
router.get("/sensor-data", getRawSensorDataPaginated)

// 1️⃣ Analytics routes (specific first)
router.get("/analytic-data", getAnalyticSensorData)
router.get("/historical-analytics", getHistoricalAnalytics)
router.get("/historical-range", getHistoricalRange)
router.get("/latest-analytics/:deviceNumber", getLatestAnalyticsData)

// 2️⃣ Specific device parameter history
router.get("/device/:deviceNumber/:parameter", getSensorDataByDeviceNumberAndParameter)

// 3️⃣ Sensor record by MongoDB ObjectId only (regex to avoid conflicts)
router.get("/:id([0-9a-fA-F]{24})", getSensorDataById)

// 5️⃣ Admin-only routes
router.delete("/cleanup", authorizeRoles("admin"), cleanupOldSensorData)

// --- 6️⃣ Scheduler Management (Admin-only) ---
router.post(
  "/scheduler/start",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    startIngestionScheduler()
    res.status(200).json({ success: true, message: "Scheduler started." })
  }),
)

router.post(
  "/scheduler/stop",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    stopIngestionScheduler()
    res.status(200).json({ success: true, message: "Scheduler stopped." })
  }),
)

router.get(
  "/scheduler/status",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    const status = getSchedulerStatus()
    res.status(200).json({ success: true, data: status })
  }),
)

router.post(
  "/scheduler/trigger/ingestion",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    await fetchAndDistributeRawData()
    res.status(200).json({ success: true, message: "Ingestion triggered manually." })
  }),
)

router.post(
  "/scheduler/trigger/cleanup",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    await cleanupOldData()
    res.status(200).json({ success: true, message: "Cleanup triggered manually." })
  }),
)

// --- 7️⃣ Alert Threshold Cache Management (Admin-only) ---
router.post(
  "/alert-cache/clear",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    clearThresholdCache()
    res.status(200).json({
      success: true,
      message: "Alert threshold cache cleared successfully.",
    })
  }),
)

router.get(
  "/alert-cache/status",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    const cachedThresholds = getCachedThresholds()
    res.status(200).json({
      success: true,
      data: {
        cacheSize: cachedThresholds.length,
        thresholds: cachedThresholds,
      },
    })
  }),
)

router.post(
  "/alert-cache/reload",
  authorizeRoles("admin"),
  asyncHandler(async (req, res) => {
    await loadThresholds()
    const cachedThresholds = getCachedThresholds()
    res.status(200).json({
      success: true,
      message: "Alert threshold cache reloaded successfully.",
      data: {
        cacheSize: cachedThresholds.length,
      },
    })
  }),
)

module.exports = router
