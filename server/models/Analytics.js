const mongoose = require('mongoose');

const AnalyticsSchema = new mongoose.Schema({
  sensorDataId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SensorData',
  },
  deviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Device',
    required: true,
  },
  deviceType: {
    type: String,
    required: true,
  },
  // Store the full processed analytics for each sensor reading
  metrics: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
  dataQuality: {
    type: Number,
  },
  rawData: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  }
});

// Create a compound index for fast queries by device and timestamp
AnalyticsSchema.index({ deviceId: 1, timestamp: -1 });
AnalyticsSchema.index({ timestamp: 1 }, { name: 'analytics_timestamp_retention' });
AnalyticsSchema.index({ sensorDataId: 1 }, { unique: true, sparse: true, name: 'sensorDataId_unique_sparse' });

module.exports = mongoose.model('Analytics', AnalyticsSchema);
