const cron = require("node-cron")
const winston = require("winston")
const SensorData = require("../models/SensorData")
const Analytics = require("../models/Analytics")
const Device = require("../models/Device")
const sensorDataService = require("../services/sensorDataService")
const { runWithLease } = require("../services/distributedLease")

// Try to import external API service with fallback
let externalApiService = null
try {
  externalApiService = require("../services/externalApiService")
} catch (error) {
  console.warn("⚠️ [Scheduler] External API service not available:", error.message)
}

// Setup logger for scheduler
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp({ format: "HH:mm:ss" }),
        winston.format.colorize({ all: true }),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : ""
          return `${timestamp} ${level}: ${message}${metaStr}`
        }),
      ),
    }),
  ],
})

// Keep track of running jobs
const scheduledJobs = new Map()
let isSchedulerRunning = false
let isIngestionJobRunning = false
let isDeviceStatusSyncRunning = false // New flag to prevent concurrent device status sync jobs
const externalFailureLogTimes = new Map()
const EXTERNAL_FAILURE_COOLDOWN_MS = 5 * 60 * 1000

const isExternalFailureCoolingDown = (key) => {
  const lastFailureAt = externalFailureLogTimes.get(key)
  return Boolean(lastFailureAt && Date.now() - lastFailureAt < EXTERNAL_FAILURE_COOLDOWN_MS)
}

const logExternalFailure = (key, error) => {
  const now = Date.now()
  externalFailureLogTimes.set(key, now)
  const signature = `failure:${error.code || "EXTERNAL_API_ERROR"}:${error.causeCode || error.message}`
  const lastLoggedAt = externalFailureLogTimes.get(signature) || 0
  if (now - lastLoggedAt < EXTERNAL_FAILURE_COOLDOWN_MS) return
  externalFailureLogTimes.set(signature, now)
  logger.warn("External API sync is temporarily unavailable", {
    source: "external-api",
    code: error.code || "EXTERNAL_API_ERROR",
    cause: error.causeCode,
    message: error.message,
  })
}

/**
 * Helper function to parse numeric values from strings with units
 * @param {string|number} value - The value to parse (e.g., "22.0 °C", "99.9 %RH", 22.5)
 * @returns {number|null} - The parsed numeric value or null if invalid
 */
/**
 * Maps the raw data from the external API to match the local SensorData schema.
 * @param {Object} rawDataPoint - A single data point from the external API.
 * @param {String} deviceId - The local MongoDB _id for the device.
 * @param {String} deviceSerialNumber - The device serial number from local database.
 * @returns {Object} The mapped data point ready to be saved.
 */
function mapExternalDataToLocalSchema(rawDataPoint, deviceId, deviceSerialNumber) {
  return sensorDataService.normalizeExternalRecord(rawDataPoint, deviceId, deviceSerialNumber)
}
/**
 * Sync device status from external API and update local database
 * This function fetches the current status of all devices from the external API
 * and updates the local Device records to cache this information
 */
const syncDeviceStatusFromExternalAPIUnlocked = async () => {
  // Check if device status sync should be skipped
  if (process.env.SKIP_DEVICE_STATUS_SYNC === 'true') {
    return
  }
  if (isExternalFailureCoolingDown("device-status")) return

  // Prevent concurrent runs
  if (isDeviceStatusSyncRunning) {
    return
  }
  isDeviceStatusSyncRunning = true

  try {
    const startTime = Date.now()

    // Step 1: Get all devices from local database
    const localDevices = await Device.find({ dataSource: { $ne: "native" } })
      .select("_id serialNumber name type status lastSeen")
      .lean()
      .maxTimeMS(10000)

    if (localDevices.length === 0) {
      return
    }

    // Step 2: Prepare device parameters for API call
    const deviceSerialNumbers = localDevices.map((device) => device.serialNumber)
    if (!externalApiService) {
      return
    }

    // Keep the comma-separated status request below practical URL limits.
    const deviceStatusData = []
    const maxRetries = 3
    let fetchSuccess = true

    for (let offset = 0; offset < deviceSerialNumbers.length; offset += 100) {
      const serialBatch = deviceSerialNumbers.slice(offset, offset + 100)
      let batchData = null
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          const result = await externalApiService.getDeviceStatus(serialBatch)
          const data = result?.data
          batchData = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []
          break
        } catch (error) {
          if (attempt === maxRetries || error.retryable === false) {
            logExternalFailure("device-status", error)
            break
          }
          await new Promise((resolve) => setTimeout(resolve, 1000 * Math.pow(2, attempt - 1)))
        }
      }
      if (!batchData) {
        fetchSuccess = false
        break
      }
      deviceStatusData.push(...batchData)
    }

    if (!fetchSuccess) {
      // A failed upstream poll is not evidence that devices are offline.
      return
    }
    externalFailureLogTimes.delete("device-status")

    // Step 4: Process the status data and update local database
    let devicesUpdated = 0
    let devicesNotFound = 0

    const statusMap = new Map()
    deviceStatusData.forEach((statusEntry) => {
      if (statusEntry.deviceNumber) {
        statusMap.set(String(statusEntry.deviceNumber).trim().toUpperCase(), {
          status: statusEntry.status === "ON" ? "online" : statusEntry.status === "OFF" ? "offline" : undefined,
          // Status polls report current state, not the device's last telemetry time.
          lastSeen: statusEntry.lastSeen ? new Date(statusEntry.lastSeen) : undefined,
          batteryLevel: statusEntry.batteryLevel,
          signalStrength: statusEntry.signalStrength,
          firmware: statusEntry.firmware || statusEntry.firmwareVersion,
          location: statusEntry.location,
        })
      }
    })

    const checkedAt = new Date()
    const statusUpdates = []
    for (const device of localDevices) {
      const externalStatus = statusMap.get(String(device.serialNumber).trim().toUpperCase())
      let updateData
      if (externalStatus) {
        updateData = { lastStatusCheck: checkedAt }
        if (device.status !== "maintenance" && externalStatus.status) updateData.status = externalStatus.status
        if (externalStatus.lastSeen && !Number.isNaN(externalStatus.lastSeen.getTime())) updateData.lastSeen = externalStatus.lastSeen
        if (externalStatus.batteryLevel !== undefined) updateData.batteryLevel = externalStatus.batteryLevel
        if (externalStatus.signalStrength !== undefined) updateData.signalStrength = externalStatus.signalStrength
        if (externalStatus.firmware) updateData.firmware = externalStatus.firmware
        if (externalStatus.location) updateData.location = externalStatus.location
        if (externalStatus.status && device.status !== externalStatus.status && device.status !== "maintenance") devicesUpdated++
      } else {
        devicesNotFound++
        updateData = {
          ...(device.status === "maintenance" ? {} : { status: "offline" }),
          lastStatusCheck: checkedAt,
        }
      }
      statusUpdates.push({ updateOne: { filter: { _id: device._id }, update: { $set: updateData } } })
    }
    if (statusUpdates.length) await Device.bulkWrite(statusUpdates, { ordered: false })

    const processingTimeMs = (Date.now() - startTime).toFixed(0)
    if (devicesUpdated > 0) {
      logger.info("Device status sync completed", {
        totalDevices: localDevices.length,
        devicesUpdated,
        devicesNotFound,
        processingTimeMs,
      })
    } else if (devicesNotFound > 0) {
      logExternalFailure("device-status-missing-records", {
        code: "DEVICE_STATUS_MISSING",
        message: `Status response did not include ${devicesNotFound} registered device(s).`,
      })
    }
  } catch (error) {
    logger.error("Device status sync failed", { error: error.message })
  } finally {
    isDeviceStatusSyncRunning = false
  }
}

const syncDeviceStatusFromExternalAPI = async () => {
  const result = await runWithLease("external-device-status-sync", syncDeviceStatusFromExternalAPIUnlocked)
  return result.acquired ? result.value : undefined
}

const syncNativeDeviceLivenessUnlocked = async () => {
  const timeoutSeconds = Math.max(60, Number.parseInt(process.env.NATIVE_DEVICE_OFFLINE_AFTER_SECONDS, 10) || 300)
  const staleBefore = new Date(Date.now() - timeoutSeconds * 1000)
  const result = await Device.updateMany(
    { dataSource: "native", status: "online", $or: [{ lastSeen: null }, { lastSeen: { $lt: staleBefore } }] },
    { $set: { status: "offline" } },
  )
  if (result.modifiedCount > 0) {
    logger.info("Native devices marked offline after missed readings", { count: result.modifiedCount, timeoutSeconds })
  }
}

const syncNativeDeviceLiveness = async () => {
  const result = await runWithLease("native-device-liveness", syncNativeDeviceLivenessUnlocked)
  return result.acquired ? result.value : undefined
}

const fetchAndDistributeRawDataUnlocked = async () => {
  if (!externalApiService) {
    return
  }
  if (isExternalFailureCoolingDown("raw-sensor-data")) return

  if (isIngestionJobRunning) {
    return
  }
  isIngestionJobRunning = true

  try {
    const startTime = Date.now()

    const localDevices = await Device.find({ dataSource: { $ne: "native" } }).select("_id serialNumber name type status dataSource").lean().maxTimeMS(10000)

    if (localDevices.length === 0) {
      isIngestionJobRunning = false
      return
    }

    let totalInserted = 0
    let devicesWithNewData = 0
    const maxRetries = 3
    const pageSize = 500
    const serialNumbers = localDevices.map((device) => String(device.serialNumber).trim().toUpperCase())
    const latestRecords = await SensorData.aggregate([
      { $match: { sensorId: { $in: serialNumbers } } },
      { $sort: { timestamp: -1 } },
      { $group: { _id: "$sensorId", timestamp: { $first: "$timestamp" } } },
    ]).option({ maxTimeMS: 15000 })
    const latestBySerial = new Map(latestRecords.map((record) => [record._id, record.timestamp]))
    const deviceStates = localDevices.map((device) => {
      return {
        device,
        lastTimestamp: latestBySerial.get(String(device.serialNumber).trim().toUpperCase()) || null,
        normalizedSerial: String(device.serialNumber).trim().toUpperCase(),
        records: [],
        scanComplete: false,
      }
    })

    let page = 0
    let totalPages = Infinity

    while (page < totalPages && deviceStates.some((state) => !state.scanComplete)) {
      let pageData = null

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          pageData = await externalApiService.getSensorData({ page, size: pageSize })
          break
        } catch (error) {
          if (attempt === maxRetries || error.retryable === false) {
            logExternalFailure("raw-sensor-data", error)
            break
          } else {
            const delay = 1000 * Math.pow(2, attempt - 1)
            await new Promise((resolve) => setTimeout(resolve, delay))
          }
        }
      }

      if (!pageData) break

      const pageRecords = Array.isArray(pageData.data?.content) ? pageData.data.content : []
      totalPages = Number(pageData.data?.totalPages ?? pageData.pagination?.totalPages ?? totalPages)
      externalFailureLogTimes.delete("raw-sensor-data")

      if (pageRecords.length === 0) break

      const recordsBySerial = new Map()
      for (const record of pageRecords) {
        const serial = String(record.deviceNumber || "").trim().toUpperCase()
        if (!recordsBySerial.has(serial)) recordsBySerial.set(serial, [])
        recordsBySerial.get(serial).push(record)
      }

      for (const state of deviceStates) {
        if (state.scanComplete) continue

        const matchingRecords = recordsBySerial.get(state.normalizedSerial) || []
        state.records.push(...matchingRecords)

        if (!state.lastTimestamp) {
          state.scanComplete = matchingRecords.length > 0
        } else if (matchingRecords.some((record) => {
          const timestamp = new Date(record.dateCreated || record.timestamp)
          return !isNaN(timestamp.getTime()) && timestamp <= state.lastTimestamp
        })) {
          state.scanComplete = true
        }
      }

      if (!Number.isFinite(totalPages) && pageRecords.length < pageSize) break
      page++
    }

    for (const state of deviceStates) {
      const { device, lastTimestamp, records: deviceRecords } = state
      const newestDeviceRecord = deviceRecords.reduce((newest, record) => {
        const timestamp = new Date(record.dateCreated || record.timestamp)
        if (isNaN(timestamp.getTime())) return newest
        return !newest || timestamp > newest.timestamp ? { timestamp, record } : newest
      }, null)

      if (newestDeviceRecord) {
        const upstreamType = String(newestDeviceRecord.record.deviceType || "").trim()
        const supportedDeviceTypes = Device.schema.path("type").enumValues
        const deviceUpdate = { lastSeen: newestDeviceRecord.timestamp }
        if (upstreamType !== "unknown" && supportedDeviceTypes.includes(upstreamType)) {
          deviceUpdate.type = upstreamType
          device.type = upstreamType
        }
        await Device.findByIdAndUpdate(device._id, deviceUpdate)
      }

      const newerRecords = deviceRecords.filter((record) => {
        const timestamp = new Date(record.dateCreated || record.timestamp)
        if (isNaN(timestamp.getTime())) {
          return false
        }
        return !lastTimestamp || timestamp > lastTimestamp
      })

      const recordsToInsert = newerRecords.map((record) => mapExternalDataToLocalSchema(record, device._id, device.serialNumber))

      if (recordsToInsert.length > 0) {
        const result = await SensorData.bulkWrite(recordsToInsert.map((record) => ({
          updateOne: {
            filter: { ingestionKey: record.ingestionKey },
            update: { $setOnInsert: record },
            upsert: true,
          },
        })), { ordered: false })
        const inserted = result.upsertedCount || 0
        totalInserted += inserted
        if (inserted > 0) devicesWithNewData++
      }
    }

    const processingTimeMs = (Date.now() - startTime).toFixed(0)
    if (totalInserted > 0) {
      logger.info("External sensor data ingested", {
        totalInserted,
        devicesWithNewData,
        processingTimeMs,
      })
    }
  } catch (error) {
    logger.error("Bulk data fetch and distribution failed", { error: error.message })
  } finally {
    isIngestionJobRunning = false
  }
}

const fetchAndDistributeRawData = async () => {
  const result = await runWithLease("external-sensor-data-ingestion", fetchAndDistributeRawDataUnlocked)
  return result.acquired ? result.value : undefined
}

const processRawSensorDataUnlocked = async () => {
  const batchSize = Math.min(5000, Math.max(100, Number.parseInt(process.env.ANALYTICS_BATCH_SIZE, 10) || 1000))
  const readings = await SensorData.find({ processedForAnalytics: { $in: [false, null] } })
    .sort({ createdAt: 1, _id: 1 })
    .limit(batchSize)
    .lean()
    .maxTimeMS(15000)
  if (!readings.length) return

  const deviceIds = [...new Set(readings.map((reading) => String(reading.deviceId))) ]
  const devices = await Device.find({ _id: { $in: deviceIds } })
    .select("name type serialNumber assignedToUser")
    .lean()
    .maxTimeMS(10000)
  const devicesById = new Map(devices.map((device) => [String(device._id), device]))
  const metricNames = {
    atmospheric_pressure: "pressure",
    wind_speed: "windSpeed",
    wind_direction: "windDirection",
    pm2_5: "pm25",
    total_solar_radiation: "solarRadiation",
    battery_level: "batteryLevel",
    signal_strength: "connectivity",
    signal_rssi_dbm: "connectivity",
  }
  const units = {
    temperature: "celsius",
    humidity: "percentage",
    pressure: "mbar",
    windSpeed: "m/s",
    windDirection: "degrees",
    rainfall: "mm",
    solarRadiation: "W/m2",
    level: "M",
    batteryLevel: "percentage",
  }
  const operations = []

  for (const reading of readings) {
    const device = devicesById.get(String(reading.deviceId))
    if (!device) continue
    const metrics = {}
    for (const [field, value] of Object.entries(sensorDataService.extractReadings(reading))) {
      const name = metricNames[field] || field
      metrics[name] = name === "connectivity"
        ? { signalStrength: value, quality: "good" }
        : { value, unit: units[name] || "unitless", quality: "good" }
    }
    const analytics = {
      sensorDataId: reading._id,
      deviceId: reading.deviceId,
      deviceType: device.type,
      timestamp: reading.timestamp,
      metrics,
      dataQuality: 100,
    }
    operations.push({
      updateOne: {
        filter: { sensorDataId: reading._id },
        update: { $setOnInsert: analytics },
        upsert: true,
      },
    })
  }

  if (operations.length) await Analytics.bulkWrite(operations, { ordered: false })
  await SensorData.updateMany(
    { _id: { $in: readings.map((reading) => reading._id) } },
    { $set: { processedForAnalytics: true } },
  ).maxTimeMS(15000)
  logger.debug("Sensor data analytics batch processed", {
    readings: readings.length,
    analyticsRecords: operations.length,
  })
}
const processRawSensorData = async () => {
  const result = await runWithLease("sensor-data-processing", processRawSensorDataUnlocked)
  return result.acquired ? result.value : undefined
}

const cleanupOldDataUnlocked = async () => {
  try {

    const retentionDays = Number.parseInt(process.env.DATA_RETENTION_DAYS) || 90
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)

    const sensorRetentionDays = Math.max(1, Number.parseInt(process.env.SENSOR_DATA_RETENTION_DAYS, 10) || 30)
    const sensorDataCutoff = new Date(Date.now() - sensorRetentionDays * 24 * 60 * 60 * 1000)
    const deletedSensorData = await SensorData.deleteMany({
      timestamp: { $lt: sensorDataCutoff },
    }).maxTimeMS(30000)

    const deletedAnalytics = await Analytics.deleteMany({
      timestamp: { $lt: cutoffDate },
    }).maxTimeMS(30000)

    logger.info("Data cleanup completed", {
      deletedSensorData: deletedSensorData.deletedCount,
      deletedAnalytics: deletedAnalytics.deletedCount,
      retentionDays,
      sensorRetentionDays,
    })
  } catch (error) {
    logger.error("Data cleanup failed", { error: error.message })
  }
}

const cleanupOldData = async () => {
  const result = await runWithLease("old-data-cleanup", cleanupOldDataUnlocked)
  return result.acquired ? result.value : undefined
}

const generateDailySummaryUnlocked = async () => {
  try {
    const today = new Date()
    const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000)

    const activeDevices = await Device.find({ status: "active" }).select("_id name type").lean().maxTimeMS(10000)

    for (const device of activeDevices) {
      const todayAnalytics = await Analytics.find({
        deviceId: device._id,
        timestamp: { $gte: startOfDay, $lt: endOfDay },
      })
        .lean()
        .maxTimeMS(10000)

      if (todayAnalytics.length === 0) continue

      const summary = {
        deviceId: device._id,
        deviceName: device.name,
        deviceType: device.type,
        date: startOfDay,
        dataPoints: todayAnalytics.length,
        averageDataQuality: Math.round(
          todayAnalytics.reduce((sum, record) => sum + (record.dataQuality || 100), 0) / todayAnalytics.length,
        ),
        metrics: {},
      }

      const metricSums = {}
      const metricCounts = {}

      todayAnalytics.forEach((record) => {
        Object.entries(record.metrics || {}).forEach(([metricName, metricData]) => {
          if (metricData.value !== undefined) {
            if (!metricSums[metricName]) {
              metricSums[metricName] = 0
              metricCounts[metricName] = 0
            }
            metricSums[metricName] += metricData.value
            metricCounts[metricName]++
          }
        })
      })

      Object.keys(metricSums).forEach((metricName) => {
        summary.metrics[metricName] = {
          average: Math.round((metricSums[metricName] / metricCounts[metricName]) * 100) / 100,
          dataPoints: metricCounts[metricName],
        }
      })

      logger.info("Daily summary generated", {
        deviceId: device._id,
        deviceName: device.name,
        dataPoints: summary.dataPoints,
        avgQuality: summary.averageDataQuality,
      })
    }

  } catch (error) {
    logger.error("Daily summary generation failed", { error: error.message })
  }
}

const generateDailySummary = async () => {
  const result = await runWithLease("daily-summary-generation", generateDailySummaryUnlocked)
  return result.acquired ? result.value : undefined
}

const startIngestionJob = () => {
  if (!externalApiService) {
    return null
  }

  const ingestionJob = cron.schedule(
    "*/3 * * * *",
    async () => {
      try {
        await fetchAndDistributeRawData()
      } catch (err) {
        logger.error("Error during bulk ingestion job", { error: err.message })
      }
    },
    {
      scheduled: false,
      name: "bulk-data-ingestion",
      timezone: process.env.TZ || "UTC",
    },
  )

  return ingestionJob
}

const startDeviceStatusSyncJob = () => {
  // Check if device status sync should be skipped
  if (process.env.SKIP_DEVICE_STATUS_SYNC === 'true') {
    return null
  }

  const deviceStatusJob = cron.schedule(
    "*/2 * * * *",
    async () => {
      try {
        await syncDeviceStatusFromExternalAPI()
      } catch (err) {
        logger.error("Error during device status sync job", { error: err.message })
      }
    },
    {
      scheduled: false,
      name: "device-status-sync",
      timezone: process.env.TZ || "UTC",
    },
  )

  return deviceStatusJob
}

const startNativeLivenessJob = () => cron.schedule(
  "* * * * *",
  async () => {
    try {
      await syncNativeDeviceLiveness()
    } catch (error) {
      logger.error("Native device liveness check failed", { error: error.message })
    }
  },
  { scheduled: false, name: "native-device-liveness", timezone: process.env.TZ || "UTC" },
)

const startIngestionScheduler = () => {
  if (isSchedulerRunning) {
    console.log("⚠️ [Scheduler] Ingestion scheduler is already running".yellow)
    return
  }

  try {
    const dataProcessingJob = cron.schedule(
      "*/5 * * * *",
      async () => {
        try {
          await processRawSensorData()
        } catch (error) {
          logger.error("Sensor data processing job failed", { error: error.message })
        }
      },
      {
        scheduled: false,
        name: "data-processing",
        timezone: process.env.TZ || "UTC",
      },
    )

    const cleanupJob = cron.schedule(
      "0 2 * * *",
      async () => {
        try {
          await cleanupOldData()
        } catch (error) {
          logger.error("Data cleanup job failed", { error: error.message })
        }
      },
      {
        scheduled: false,
        name: "data-cleanup",
        timezone: process.env.TZ || "UTC",
      },
    )

    const summaryJob = cron.schedule(
      "59 23 * * *",
      async () => {
        try {
          await generateDailySummary()
        } catch (error) {
          logger.error("Daily summary job failed", { error: error.message })
        }
      },
      {
        scheduled: false,
        name: "daily-summary",
        timezone: process.env.TZ || "UTC",
      },
    )

    const bulkIngestionJob = startIngestionJob()

    const deviceStatusJob = startDeviceStatusSyncJob()
    const nativeLivenessJob = startNativeLivenessJob()

    dataProcessingJob.start()
    cleanupJob.start()
    summaryJob.start()

    if (bulkIngestionJob) {
      bulkIngestionJob.start()
    }

    if (deviceStatusJob) {
      deviceStatusJob.start()
    }
    nativeLivenessJob.start()

    scheduledJobs.set("data-processing", dataProcessingJob)
    scheduledJobs.set("data-cleanup", cleanupJob)
    scheduledJobs.set("daily-summary", summaryJob)

    if (bulkIngestionJob) {
      scheduledJobs.set("bulk-data-ingestion", bulkIngestionJob)
    }

    if (deviceStatusJob) {
      scheduledJobs.set("device-status-sync", deviceStatusJob)
    }
    scheduledJobs.set("native-device-liveness", nativeLivenessJob)

    isSchedulerRunning = true

    if (deviceStatusJob) {
      setTimeout(() => {
        syncDeviceStatusFromExternalAPI().catch((error) => {
          logger.error("Initial device status sync failed", { error: error.message })
        })
      }, 3000)
    }

    setTimeout(() => {
      fetchAndDistributeRawData().catch((error) => {
        logger.error("Initial bulk data fetch failed", { error: error.message })
      })
    }, 5000)

    logger.info("Enhanced ingestion scheduler started", {
      jobs: Array.from(scheduledJobs.keys()),
      initialProcessingDelay: 5000,
      externalApiAvailable: !!externalApiService,
      deviceStatusSyncEnabled: !!deviceStatusJob,
    })
  } catch (error) {
    logger.error("Failed to start enhanced ingestion scheduler", { error: error.message })
    throw error
  }
}

const stopIngestionScheduler = () => {
  try {
    scheduledJobs.forEach((job) => {
      try {
        job.stop()
        job.destroy()
      } catch (jobError) {
        logger.warn("Scheduled job did not stop cleanly", { error: jobError.message })
      }
    })

    scheduledJobs.clear()
    isSchedulerRunning = false

    logger.info("Ingestion scheduler stopped")
  } catch (error) {
    logger.error("Error stopping ingestion scheduler", { error: error.message })
  }
}

const getSchedulerStatus = () => {
  const activeJobs = Array.from(scheduledJobs.keys())
  return {
    isRunning: isSchedulerRunning,
    activeJobs: activeJobs,
    jobCount: scheduledJobs.size,
    externalApiAvailable: !!externalApiService,
    jobDetails: activeJobs.reduce((details, jobName) => {
      const job = scheduledJobs.get(jobName)
      details[jobName] = {
        running: job ? job.running : false,
        nextRun: job ? job.nextDate() : null,
      }
      return details
    }, {}),
  }
}

const restartIngestionScheduler = () => {
  console.log("🔄 [Scheduler] Restarting ingestion scheduler...".blue)

  if (isSchedulerRunning) {
    stopIngestionScheduler()
  }

  setTimeout(() => {
    startIngestionScheduler()
  }, 2000)
}

module.exports = {
  startIngestionJob,
  startIngestionScheduler,
  stopIngestionScheduler,
  restartIngestionScheduler,
  getSchedulerStatus,
  processRawSensorData,
  cleanupOldData,
  generateDailySummary,
  mapExternalDataToLocalSchema,
  fetchAndDistributeRawData,
  syncDeviceStatusFromExternalAPI,
  startDeviceStatusSyncJob,
}
