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
      },

      sensorId: {
        type: String,
        uppercase: true,
        trim: true,
      },

      // Stable key supplied by the native gateway or upstream source. This
      // makes ingestion retries safe across concurrent API/worker instances.
      ingestionKey: {
        type: String,
        select: false,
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

  sensorDataSchema.index({ deviceId: 1, timestamp: -1 })
  sensorDataSchema.index({ sensorId: 1, timestamp: -1 })
  sensorDataSchema.index({ timestamp: 1 }, { name: "sensorData_timestamp_retention" })
  sensorDataSchema.index({ processedForAnalytics: 1, createdAt: 1, _id: 1 }, { name: "analytics_processing_queue" })
  sensorDataSchema.index({ ingestionKey: 1 }, { unique: true, sparse: true, name: "ingestionKey_unique_sparse" })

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
