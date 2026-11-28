const cron = require("node-cron")
const winston = require("winston")
const SensorData = require("../models/SensorData")
const Analytics = require("../models/Analytics")
const Device = require("../models/Device")
const sensorDataService = require("../services/sensorDataService")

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
const syncDeviceStatusFromExternalAPI = async () => {
  // Check if device status sync should be skipped
  if (process.env.SKIP_DEVICE_STATUS_SYNC === 'true') {
    console.log("⚠️ [Scheduler] Device status sync is disabled via environment variable")
    return
  }

  // Prevent concurrent runs
  if (isDeviceStatusSyncRunning) {
    console.log("⚠️ [Scheduler] Device status sync is already running, skipping this run.".yellow)
    return
  }
  isDeviceStatusSyncRunning = true

  try {
    console.log("🔄 [Scheduler] Starting device status synchronization...")
    const startTime = Date.now()

    // Step 1: Get all devices from local database
    const localDevices = await Device.find({ dataSource: { $ne: "native" } })
      .select("_id serialNumber name type status lastSeen")
      .lean()
      .maxTimeMS(10000)

    if (localDevices.length === 0) {
      console.log("⚠️ [Scheduler] No devices found in local database")
      return
    }

    console.log(`🔍 [Scheduler] Found ${localDevices.length} devices to check status for`)

    // Step 2: Prepare device parameters for API call
    const deviceSerialNumbers = localDevices.map((device) => device.serialNumber)
    const devicesParam = deviceSerialNumbers.join(",")

    console.log(`📡 [Scheduler] Requesting status for devices: ${devicesParam}`)

    if (!externalApiService) {
      console.warn("⚠️ [Scheduler] External API service is unavailable; device status sync was skipped.")
      return
    }

    // Step 3: Call external API to get device status
    let deviceStatusData = []
    const maxRetries = 3
    let fetchSuccess = false

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`🔗 [Scheduler] Attempt ${attempt}/${maxRetries}: Calling external API...`)
        const result = await externalApiService.getDeviceStatus(deviceSerialNumbers)
        const data = result?.data
        deviceStatusData = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []
        console.log(`✅ [Scheduler] Successfully parsed ${deviceStatusData.length} device status records`)
        fetchSuccess = true
        break
      } catch (error) {
        const errorMessage = error.message || "External API request failed"

        console.error(`❌ [Scheduler] Fetch error details:`)
        console.error(`   - Error type: ${error.name}`)
        console.error(`   - Error message: ${errorMessage}`)
        console.error(`   - Attempt: ${attempt}/${maxRetries}`)

        if (attempt < maxRetries) {
          const delay = 1000 * Math.pow(2, attempt - 1)
          console.warn(
            `⚠️ [Scheduler] Device status fetch failed (Attempt ${attempt}/${maxRetries}): ${errorMessage}. Retrying in ${delay}ms...`,
          )
          await new Promise((res) => setTimeout(res, delay))
        } else {
          console.error(`❌ [Scheduler] Failed to fetch device status after ${maxRetries} attempts: ${errorMessage}`)
        }
      }
    }

    if (!fetchSuccess) {
      console.log("⚠️ [Scheduler] Could not fetch device status from external API")
      console.log("💡 [Scheduler] Device status sync will be skipped. Individual device data fetching will continue.")

      // Don't mark all devices as unknown, just update the lastStatusCheck
      await Device.updateMany({}, { lastStatusCheck: new Date() })
      return
    }

    console.log(`✅ [Scheduler] Successfully fetched status for ${deviceStatusData.length} devices from external API`)

    // Step 4: Process the status data and update local database
    let devicesUpdated = 0
    let devicesUnchanged = 0
    let devicesNotFound = 0

    const statusMap = new Map()
    deviceStatusData.forEach((statusEntry) => {
      if (statusEntry.deviceNumber) {
        statusMap.set(statusEntry.deviceNumber, {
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

    for (const device of localDevices) {
      try {
        const externalStatus = statusMap.get(device.serialNumber)

        if (externalStatus) {
          const updateData = { lastStatusCheck: new Date() }
          if (device.status !== "maintenance" && externalStatus.status) updateData.status = externalStatus.status
          if (externalStatus.lastSeen && !Number.isNaN(externalStatus.lastSeen.getTime())) updateData.lastSeen = externalStatus.lastSeen

          if (externalStatus.batteryLevel !== undefined) {
            updateData.batteryLevel = externalStatus.batteryLevel
          }
          if (externalStatus.signalStrength !== undefined) {
            updateData.signalStrength = externalStatus.signalStrength
          }
          if (externalStatus.firmware) {
            updateData.firmware = externalStatus.firmware
          }
          if (externalStatus.location) {
            updateData.location = externalStatus.location
          }

          if (externalStatus.status && device.status !== externalStatus.status && device.status !== "maintenance") {
            await Device.findByIdAndUpdate(device._id, updateData)
            devicesUpdated++
            console.log(
              `📝 [Scheduler] Updated device ${device.name} (${device.serialNumber}) status: ${device.status} -> ${externalStatus.status}`,
            )
          } else {
            await Device.findByIdAndUpdate(device._id, updateData)
            devicesUnchanged++
          }
        } else {
          devicesNotFound++
          await Device.findByIdAndUpdate(device._id, {
            ...(device.status === "maintenance" ? {} : { status: "offline" }),
            lastStatusCheck: new Date(),
          })
          console.log(
            `⚠️ [Scheduler] Device ${device.name} (${device.serialNumber}) not found in external API, marking as offline`,
          )
        }
      } catch (updateError) {
        console.error(`❌ [Scheduler] Error updating device ${device.serialNumber}:`, updateError.message)
      }
    }

    const processingTimeMs = (Date.now() - startTime).toFixed(0)
    console.log(`✅ [Scheduler] Device status sync completed:`)
    console.log(`\t- Total devices checked: ${localDevices.length}`)
    console.log(`\t- Devices updated: ${devicesUpdated}`)
    console.log(`\t- Devices unchanged: ${devicesUnchanged}`)
    console.log(`\t- Devices not found in API: ${devicesNotFound}`)
    console.log(`\t- Processing time: ${processingTimeMs}ms`)

    logger.info("Device status sync completed", {
      totalDevices: localDevices.length,
      devicesUpdated,
      devicesUnchanged,
      devicesNotFound,
      processingTimeMs,
    })
  } catch (error) {
    logger.error("Device status sync failed", { error: error.message })
    console.error("❌ [Scheduler] Device status sync error:", error.message)
    console.error("❌ [Scheduler] Full error stack:", error.stack)
  } finally {
    isDeviceStatusSyncRunning = false
  }
}

const syncNativeDeviceLiveness = async () => {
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

const fetchAndDistributeRawData = async () => {
  if (!externalApiService) {
    console.warn("⚠️ [Scheduler] External API service not available, skipping data fetch".yellow)
    return
  }

  if (isIngestionJobRunning) {
    console.log("⚠️ [Scheduler] Ingestion job is already running, skipping this run.".yellow)
    return
  }
  isIngestionJobRunning = true

  try {
    console.log("🔄 [Scheduler] Starting bulk data fetch and distribution...")
    const startTime = Date.now()

    const localDevices = await Device.find({ dataSource: { $ne: "native" } }).select("_id serialNumber name type status dataSource").lean().maxTimeMS(10000)

    if (localDevices.length === 0) {
      console.log("⚠️ [Scheduler] No devices found in local database")
      isIngestionJobRunning = false
      return
    }

    console.log(`🔍 [Scheduler] Found ${localDevices.length} local devices:`)
    localDevices.forEach((device, index) => {
      console.log(`   ${index + 1}. Serial: ${device.serialNumber}, Name: ${device.name}, Status: ${device.status}`)
    })

    let totalInserted = 0
    let totalDuplicates = 0
    let totalInvalidTimestamps = 0
    let devicesProcessed = 0
    let devicesWithNewData = 0
    let processingErrors = 0
    const maxRetries = 3
    const pageSize = 500
    const deviceStates = await Promise.all(localDevices.map(async (device) => {
      const latestRecord = await SensorData.findOne({ sensorId: device.serialNumber }).sort({ timestamp: -1 }).lean()
      return {
        device,
        lastTimestamp: latestRecord?.timestamp || null,
        normalizedSerial: String(device.serialNumber).trim().toUpperCase(),
        records: [],
        scanComplete: false,
      }
    }))

    deviceStates.forEach(({ device, lastTimestamp }) => {
      console.log(`🔄 [Scheduler] Preparing ${device.name} (${device.serialNumber}); local watermark: ${lastTimestamp?.toISOString() || "None"}`)
    })

    let page = 0
    let totalPages = Infinity
    let pagesFetched = 0

    while (page < totalPages && deviceStates.some((state) => !state.scanComplete)) {
      let pageData = null

      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          pageData = await externalApiService.getSensorData({ page, size: pageSize })
          break
        } catch (error) {
          if (attempt === maxRetries) {
            processingErrors++
            console.error(`❌ [Scheduler] Failed to fetch raw data page ${page} after ${maxRetries} attempts: ${error.message}`)
          } else {
            const delay = 1000 * Math.pow(2, attempt - 1)
            console.warn(`⚠️ [Scheduler] Raw data page ${page} failed (attempt ${attempt}/${maxRetries}); retrying in ${delay}ms.`)
            await new Promise((resolve) => setTimeout(resolve, delay))
          }
        }
      }

      if (!pageData) break

      const pageRecords = Array.isArray(pageData.data?.content) ? pageData.data.content : []
      totalPages = Number(pageData.data?.totalPages ?? pageData.pagination?.totalPages ?? totalPages)
      pagesFetched++

      if (pageRecords.length === 0) break

      for (const state of deviceStates) {
        if (state.scanComplete) continue

        const matchingRecords = pageRecords.filter((record) =>
          String(record.deviceNumber || "").trim().toUpperCase() === state.normalizedSerial,
        )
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

    console.log(`📄 [Scheduler] Scanned ${pagesFetched} external API page(s) at ${pageSize} records per page.`)

    for (const state of deviceStates) {
      const { device, lastTimestamp, records: deviceRecords } = state
      devicesProcessed++

      const newestDeviceRecord = deviceRecords.reduce((newest, record) => {
        const timestamp = new Date(record.dateCreated || record.timestamp)
        if (isNaN(timestamp.getTime())) return newest
        return !newest || timestamp > newest.timestamp ? { timestamp, record } : newest
      }, null)

      console.log(`📄 [Scheduler] ${device.serialNumber}: matched ${deviceRecords.length} upstream record(s).`)
      if (newestDeviceRecord) {
        console.log(`   - Newest upstream record: ${newestDeviceRecord.timestamp.toISOString()}`)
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
          totalInvalidTimestamps++
          console.warn(`⚠️ [Scheduler] Skipping ${device.serialNumber} record with invalid timestamp.`)
          return false
        }
        return !lastTimestamp || timestamp > lastTimestamp
      })

      const existingTimestamps = newerRecords.length
        ? await SensorData.find({
            sensorId: device.serialNumber,
            timestamp: { $in: newerRecords.map((record) => new Date(record.dateCreated || record.timestamp)) },
          }, { timestamp: 1 })
        : []
      const existingTimestampsSet = new Set(existingTimestamps.map((record) => record.timestamp.toISOString()))
      const recordsToInsert = newerRecords.filter((record) => {
        const timestamp = new Date(record.dateCreated || record.timestamp).toISOString()
        if (existingTimestampsSet.has(timestamp)) {
          totalDuplicates++
          return false
        }
        return true
      }).map((record) => mapExternalDataToLocalSchema(record, device._id, device.serialNumber))

      if (recordsToInsert.length > 0) {
        await SensorData.insertMany(recordsToInsert)
        totalInserted += recordsToInsert.length
        devicesWithNewData++
        console.log(`✅ [Scheduler] Ingestion for ${device.serialNumber}: inserted ${recordsToInsert.length} new record(s).`)
      } else {
        console.log(`ℹ️ [Scheduler] Ingestion for ${device.serialNumber}: no new records beyond the local watermark.`)
      }
    }

    const processingTimeMs = (Date.now() - startTime).toFixed(0)
    console.log(`✅ [Scheduler] Bulk ingestion completed:`)
    console.log(`\t- Total records inserted: ${totalInserted}`)
    console.log(`\t- Total duplicates skipped: ${totalDuplicates}`)
    console.log(`\t- Total invalid timestamps skipped: ${totalInvalidTimestamps}`)
    console.log(`\t- Devices processed: ${devicesProcessed}`)
    console.log(`\t- Devices with new data: ${devicesWithNewData}`)
    console.log(`\t- Processing errors: ${processingErrors}`)
    console.log(`\t- Processing time: ${processingTimeMs}ms`)

    logger.info("Bulk data ingestion completed", {
      totalInserted,
      totalDuplicates,
      devicesProcessed,
      devicesWithNewData,
      processingTimeMs,
    })
  } catch (error) {
    logger.error("Bulk data fetch and distribution failed", { error: error.message })
    console.error("❌ [Scheduler] Bulk ingestion error:", error.message)
  } finally {
    isIngestionJobRunning = false
  }
}

const processRawSensorData = async () => {
  try {
    logger.info("Starting raw sensor data processing")
    console.log("📊 [Scheduler] Processing raw sensor data...".cyan)

    const latestAnalytics = await Analytics.findOne()
      .sort({ timestamp: -1 })
      .select("timestamp")
      .lean()
      .maxTimeMS(10000)

    const fromDate =
      latestAnalytics && latestAnalytics.timestamp
        ? new Date(latestAnalytics.timestamp.getTime() + 1)
        : new Date(Date.now() - 24 * 60 * 60 * 1000)

    const unprocessedData = await SensorData.find({
      timestamp: { $gte: fromDate },
      createdAt: { $lte: new Date() },
    })
      .sort({ timestamp: 1 })
      .limit(1000)
      .lean()
      .maxTimeMS(15000)

    if (unprocessedData.length === 0) {
      console.log("📊 [Scheduler] No new sensor data to process".gray)
      return
    }

    console.log(`📊 [Scheduler] Processing ${unprocessedData.length} sensor readings...`.blue)

    const deviceGroups = {}

    unprocessedData.forEach((reading) => {
      if (!deviceGroups[reading.deviceId]) {
        deviceGroups[reading.deviceId] = []
      }
      deviceGroups[reading.deviceId].push(reading)
    })

    let processedCount = 0

    for (const [deviceId, readings] of Object.entries(deviceGroups)) {
      try {
        const device = await Device.findById(deviceId)
          .select("name type serialNumber assignedToUser")
          .lean()
          .maxTimeMS(8000)

        if (!device) {
          logger.warn("Device not found during processing", { deviceId })
          continue
        }

        for (const reading of readings) {
          const analyticsData = {
            deviceId: reading.deviceId,
            deviceType: device.type,
            timestamp: reading.timestamp,
            rawData: reading,
            metrics: {},
          }

          if (reading.temperature !== undefined) {
            analyticsData.metrics.temperature = {
              value: reading.temperature,
              unit: "celsius",
              quality: reading.temperature_quality || "good",
            }
          }

          if (reading.humidity !== undefined) {
            analyticsData.metrics.humidity = {
              value: reading.humidity,
              unit: "percentage",
              quality: reading.humidity_quality || "good",
            }
          }

          if (reading.atmosphericPressure !== undefined) {
            analyticsData.metrics.pressure = {
              value: reading.atmosphericPressure,
              unit: "mbar",
              quality: reading.pressure_quality || "good",
            }
          }

          if (reading.pm25 !== undefined) {
            analyticsData.metrics.pm25 = {
              value: reading.pm25,
              unit: "ug/m³",
              quality: reading.pm25_quality || "good",
            }
          }

          if (reading.pm10 !== undefined) {
            analyticsData.metrics.pm10 = {
              value: reading.pm10,
              unit: "ug/m³",
              quality: reading.pm10_quality || "good",
            }
          }

          if (reading.windSpeed !== undefined) {
            analyticsData.metrics.windSpeed = {
              value: reading.windSpeed,
              unit: "m/s",
              quality: reading.wind_quality || "good",
            }
          }

          if (reading.windDir !== undefined) {
            analyticsData.metrics.windDirection = {
              value: reading.windDir,
              unit: "degrees",
              quality: reading.wind_quality || "good",
            }
          }

          if (reading.rainfall !== undefined) {
            analyticsData.metrics.rainfall = {
              value: reading.rainfall,
              unit: "mm",
              quality: reading.rain_quality || "good",
            }
          }

          if (reading.totalSolarRadiation !== undefined) {
            analyticsData.metrics.solarRadiation = {
              value: reading.totalSolarRadiation,
              unit: "W/m²",
              quality: reading.level_quality || "good",
            }
          }

          if (reading.level !== undefined) {
            analyticsData.metrics.level = {
              value: reading.level,
              unit: "M",
              quality: reading.solar_quality || "good",
            }
          }

          if (reading.signalStrength !== undefined) {
            analyticsData.metrics.connectivity = {
              signalStrength: reading.signalStrength,
              quality: reading.signal_quality || "good",
            }
          }

          

          const qualityFactors = []
          Object.values(analyticsData.metrics).forEach((metric) => {
            if (metric.quality) {
              qualityFactors.push(metric.quality === "good" ? 100 : metric.quality === "fair" ? 70 : 30)
            }
          })

          analyticsData.dataQuality =
            qualityFactors.length > 0
              ? Math.round(qualityFactors.reduce((a, b) => a + b, 0) / qualityFactors.length)
              : 100

          try {
            await Analytics.create(analyticsData)
            processedCount++
          } catch (createError) {
            if (createError.code === 11000) {
              console.log(`⚠️ [Scheduler] Duplicate analytics entry skipped for device ${deviceId}`)
            } else {
              throw createError
            }
          }
        }

        logger.info("Processed device readings", { deviceId, readingCount: readings.length })
      } catch (deviceError) {
        logger.error("Error processing device data", {
          deviceId,
          error: deviceError.message,
        })
      }
    }

    console.log(`✅ [Scheduler] Processed ${processedCount} readings into analytics`.green)
    logger.info("Sensor data processing completed", { processedCount })
  } catch (error) {
    logger.error("Raw sensor data processing failed", { error: error.message })
    console.error("❌ [Scheduler] Sensor data processing error:", error.message)
  }
}

const cleanupOldData = async () => {
  try {
    console.log("🧹 [Scheduler] Starting data cleanup...".yellow)

    const retentionDays = Number.parseInt(process.env.DATA_RETENTION_DAYS) || 90
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)

    const sensorDataCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    const deletedSensorData = await SensorData.deleteMany({
      timestamp: { $lt: sensorDataCutoff },
    }).maxTimeMS(30000)

    const deletedAnalytics = await Analytics.deleteMany({
      timestamp: { $lt: cutoffDate },
    }).maxTimeMS(30000)

    console.log(
      `🧹 [Scheduler] Cleanup completed - Removed ${deletedSensorData.deletedCount} sensor readings and ${deletedAnalytics.deletedCount} analytics entries`
        .green,
    )
    logger.info("Data cleanup completed", {
      deletedSensorData: deletedSensorData.deletedCount,
      deletedAnalytics: deletedAnalytics.deletedCount,
      retentionDays,
    })
  } catch (error) {
    logger.error("Data cleanup failed", { error: error.message })
    console.error("❌ [Scheduler] Data cleanup error:", error.message)
  }
}

const generateDailySummary = async () => {
  try {
    console.log("📈 [Scheduler] Generating daily summary...".blue)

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

    console.log(`📈 [Scheduler] Daily summary completed for ${activeDevices.length} devices`.green)
  } catch (error) {
    logger.error("Daily summary generation failed", { error: error.message })
    console.error("❌ [Scheduler] Daily summary error:", error.message)
  }
}

const startIngestionJob = () => {
  if (!externalApiService) {
    console.warn("⚠️ [Scheduler] External API service not available, skipping ingestion job".yellow)
    return null
  }

  console.log("🚀 [Scheduler] Starting bulk sensor data ingestion job...")

  const ingestionJob = cron.schedule(
    "*/3 * * * *",
    async () => {
      console.log("🔄 [Scheduler] Running scheduled bulk sensor data ingestion job...")
      try {
        await fetchAndDistributeRawData()
        console.log("✅ [Scheduler] Bulk ingestion job completed successfully.")
      } catch (err) {
        logger.error("Error during bulk ingestion job", { error: err.message })
        console.error("❌ [Scheduler] Error during bulk ingestion job:", err.message)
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
    console.log("⚠️ [Scheduler] Device status sync job is disabled via environment variable")
    return null
  }

  console.log("🚀 [Scheduler] Starting device status synchronization job...")

  const deviceStatusJob = cron.schedule(
    "*/2 * * * *",
    async () => {
      console.log("🔄 [Scheduler] Running scheduled device status sync job...")
      try {
        await syncDeviceStatusFromExternalAPI()
        console.log("✅ [Scheduler] Device status sync job completed successfully.")
      } catch (err) {
        logger.error("Error during device status sync job", { error: err.message })
        console.error("❌ [Scheduler] Error during device status sync job:", err.message)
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
    console.log("🚀 [Scheduler] Starting enhanced ingestion scheduler...".green.bold)

    const dataProcessingJob = cron.schedule(
      "*/5 * * * *",
      () => {
        processRawSensorData()
      },
      {
        scheduled: false,
        name: "data-processing",
        timezone: process.env.TZ || "UTC",
      },
    )

    const cleanupJob = cron.schedule(
      "0 2 * * *",
      () => {
        cleanupOldData()
      },
      {
        scheduled: false,
        name: "data-cleanup",
        timezone: process.env.TZ || "UTC",
      },
    )

    const summaryJob = cron.schedule(
      "59 23 * * *",
      () => {
        generateDailySummary()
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

    console.log("✅ [Scheduler] Enhanced ingestion scheduler started successfully".green)
    console.log("📅 [Scheduler] Jobs scheduled:".blue)
    console.log("   • Data processing: Every 5 minutes".gray)
    console.log("   • Data cleanup: Daily at 2:00 AM".gray)
    console.log("   • Daily summary: Daily at 11:59 PM".gray)
    if (deviceStatusJob) {
      console.log("   • Device status sync: Every 2 minutes".gray)
    } else {
      console.log("   • Device status sync: DISABLED (SKIP_DEVICE_STATUS_SYNC=true)".yellow)
    }
    if (bulkIngestionJob) {
      console.log("   • Bulk data ingestion: Every 3 minutes".gray)
    }

    if (deviceStatusJob) {
      setTimeout(() => {
        console.log("🚀 [Scheduler] Running initial device status sync...".blue)
        syncDeviceStatusFromExternalAPI().catch((error) => {
          console.error("❌ [Scheduler] Initial device status sync failed:", error.message)
        })
      }, 3000)
    }

    setTimeout(() => {
      console.log("🚀 [Scheduler] Running initial bulk data fetch...".blue)
      fetchAndDistributeRawData().catch((error) => {
        console.error("❌ [Scheduler] Initial bulk data fetch failed:", error.message)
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
    console.error("❌ [Scheduler] Failed to start enhanced ingestion scheduler:", error.message)
    throw error
  }
}

const stopIngestionScheduler = () => {
  try {
    console.log("🛑 [Scheduler] Stopping ingestion scheduler...".yellow)

    scheduledJobs.forEach((job, name) => {
      try {
        job.stop()
        job.destroy()
        console.log(`   • Stopped ${name}`.gray)
      } catch (jobError) {
        console.error(`   • Error stopping ${name}:`, jobError.message)
      }
    })

    scheduledJobs.clear()
    isSchedulerRunning = false

    console.log("✅ [Scheduler] Ingestion scheduler stopped".green)
    logger.info("Ingestion scheduler stopped")
  } catch (error) {
    logger.error("Error stopping ingestion scheduler", { error: error.message })
    console.error("❌ [Scheduler] Error stopping scheduler:", error.message)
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
