const mongoose = require("mongoose")

// Check if the SensorData model already exists to prevent Mongoose's OverwriteModelError
if (mongoose.models.SensorData) {
  module.exports = mongoose.models.SensorData
} else {
  const sensorDataSchema = new mongoose.Schema(
    {
      deviceId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Device",
        required: [true, "Device ID is required"],
        index: true,
      },

      sensorId: {
        type: String,
        index: true,
        uppercase: true,
        trim: true,
      },

      sessionId: {
        type: String,
      },

      order: {
        type: Number,
      },

      sensorType: {
        type: String,
        required: false,
        enum: {
          values: [
            "air_quality",
            "temperature_humidity",
            "WeatherS",
            "Level1",
            "multi_sensor",
            "air_quality_noise",
            "generic",
            "raw",
            "unknown",
            "Level2",
            "radar_level_sensor",
            "pressure_transmitter",
            "submersible_level_sensor",
            "guided_wave_radar",
            "laser_level_sensor",
            "float_switch",
            "capacitive_level_sensor",
            "vibrating_fork",
            "load_cell",
          ],
        },
      },
      timestamp: {
        type: Date,
        required: [true, "Timestamp is required"],
      },
      source: {
        type: String,
        enum: ["external_api", "native_device"],
        default: "external_api",
        index: true,
      },
      // Raw data payload from the external API
      data: {
        header: String,
        version: String,
        deviceNumber: String,
        session: String,
        order: String,
        length: String,
        body: Object,
        end: String,
      },
      // Individual sensor values extracted for easier querying and indexing
      temperature: Number,
      humidity: Number,
      ultrasonic_liquid_level: Number,
      pressure_level: Number,
      liquid_level_raw: Number,
      battery_level: Number,
      signal_rssi_dbm: Number,
      signal_rssi_raw: Number,
      level: Number, 
      // Status information
      status: {
        type: String,
        enum: ["online", "offline", "unknown"],
        default: "unknown",
      },
      // Add other specific sensor fields as needed for different device types
      pm2_5: Number,
      pm10: Number,
      co2: Number,
      atmospheric_pressure: Number,
      wind_speed: Number,
      wind_direction: String,
      rainfall: Number,
      total_solar_radiation: Number,
      noise: Number,
      error_code: Number,

      // Additional fields for processing and metadata
      processedForAnalytics: {
        type: Boolean,
        default: false,
      },
      processed: {
        type: Boolean,
        default: false,
      },
      processingInfo: {
        calculationMethod: String,
        processedAt: Date,
        sensorType: String,
        validationPassed: Boolean,
        error: String,
      },
    },
    {
      timestamps: true, // Adds createdAt and updatedAt timestamps
      strict: false, // Allows other fields to be added dynamically
    },
  )

  // --- SUGGESTION IMPLEMENTED: COMPOUND INDEX FOR QUERIES ---
  // A compound index on deviceId and timestamp will significantly improve the performance
  // of queries that filter by both fields, such as in getSensorDataByDeviceIdAndParameter.
  sensorDataSchema.index({ deviceId: 1, timestamp: -1 })
  // --- END OF SUGGESTION ---

  // Post-Save Middleware to trigger volume processing
  sensorDataSchema.post("save", async (doc) => {
    try {
      const Device = mongoose.model("Device")
      let Tank
      try {
        Tank = mongoose.model("Tank")
      } catch {
        return
      }

      const device = await Device.findById(doc.deviceId)
      if (!device) {
        console.warn("[SensorData] Device reference missing during post-save processing", {
          sensorDataId: String(doc._id),
        })
        return
      }

      const tank = await Tank.findOne({ device: device._id })
      if (!tank) return

      const volumeService = require("../services/volumeCalculationService")
      const volumeResult = volumeService.calculateVolumeFromReading(doc, tank)

      if (volumeResult.success) {
        await Tank.findByIdAndUpdate(tank._id, {
          $set: {
            currentVolume: volumeResult.volume,
            currentLevel: volumeResult.level,
            lastReadingAt: doc.timestamp || doc.createdAt,
          },
          $inc: { readingCount: 1 },
        })
      }

      await mongoose.model("SensorData").findByIdAndUpdate(doc._id, {
        $set: {
          processed: true,
          "processingInfo.calculationMethod": volumeResult.calculationMethod || tank.shape,
          "processingInfo.sensorType": device.type,
          "processingInfo.processedAt": new Date(),
          "processingInfo.validationPassed": volumeResult.success,
          "processingInfo.error": volumeResult.message,
        },
      })
    } catch (error) {
      console.error("[SensorData] Post-save processing failed", {
        sensorDataId: String(doc._id),
        error: error.message,
      })
    }
  })
  // Post-Save Error Middleware
  sensorDataSchema.post("save", (error, doc, next) => {
    if (error.name === "ValidationError") {
      console.error(`❌ Sensor data validation failed for device ${doc?.deviceId}:`, error.message)
    } else if (error.code === 11000) {
      console.error(`❌ Duplicate sensor data entry for device ${doc?.deviceId}`)
    }
    next(error)
  })

  // Configure schema options
  sensorDataSchema.set("toJSON", { virtuals: true })
  sensorDataSchema.set("toObject", { virtuals: true })

  // Create the model from the schema
  const SensorData = mongoose.model("SensorData", sensorDataSchema)
  module.exports = SensorData
}
