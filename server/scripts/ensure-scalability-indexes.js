if (process.env.NODE_ENV !== "production") require("dotenv").config()

const mongoose = require("mongoose")

const run = async () => {
  const uri = process.env.DB_URL || process.env.MONGODB_URI
  if (!uri) throw new Error("Set DB_URL (or MONGODB_URI) before creating indexes")

  await mongoose.connect(uri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 15000,
  })

  const collection = mongoose.connection.collection("sensordatas")
  await collection.createIndex({ deviceId: 1, timestamp: -1 }, { name: "deviceId_1_timestamp_-1" })
  await collection.createIndex({ sensorId: 1, timestamp: -1 }, { name: "sensorId_1_timestamp_-1" })
  await collection.createIndex({ timestamp: 1 }, { name: "sensorData_timestamp_retention" })
  await collection.createIndex(
    { ingestionKey: 1 },
    { name: "ingestionKey_unique_sparse", unique: true, sparse: true },
  )
  await collection.createIndex(
    { processedForAnalytics: 1, createdAt: 1, _id: 1 },
    { name: "analytics_processing_queue" },
  )
  const analytics = mongoose.connection.collection("analytics")
  await analytics.createIndex({ timestamp: 1 }, { name: "analytics_timestamp_retention" })
  await analytics.createIndex(
    { sensorDataId: 1 },
    { name: "sensorDataId_unique_sparse", unique: true, sparse: true },
  )
  const devices = mongoose.connection.collection("devices")
  await devices.createIndex(
    { assignedToUser: 1, createdAt: -1, _id: 1 },
    { name: "assignedToUser_createdAt_page" },
  )
  await devices.createIndex({ createdAt: -1, _id: 1 }, { name: "createdAt_page" })
  await devices.createIndex({ assignedToUser: 1, name: 1, _id: 1 }, { name: "assignedToUser_name_page" })
  await devices.createIndex({ name: 1, _id: 1 }, { name: "name_page" })

  process.stdout.write("Scalability indexes are ready.\n")
}

run()
  .catch((error) => {
    process.stderr.write(`Could not create scalability indexes: ${error.message}\n`)
    process.exitCode = 1
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
  })
