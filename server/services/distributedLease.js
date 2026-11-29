const crypto = require("crypto")
const mongoose = require("mongoose")

const runWithLease = async (key, task, { leaseMs = 2 * 60 * 1000 } = {}) => {
  const collection = mongoose.connection.db?.collection("scheduler_leases")
  if (!collection) throw new Error("MongoDB is not connected; scheduler lease unavailable")

  const owner = `${process.pid}:${crypto.randomUUID()}`
  const acquire = async () => {
    const now = new Date()
    try {
      const result = await collection.updateOne(
        { _id: key, $or: [{ expiresAt: { $lte: now } }, { owner }] },
        { $set: { owner, expiresAt: new Date(now.getTime() + leaseMs), updatedAt: now } },
        { upsert: true },
      )
      return result.modifiedCount === 1 || result.upsertedCount === 1
    } catch (error) {
      if (error.code === 11000) return false // Another process holds the lease.
      throw error
    }
  }

  if (!(await acquire())) return { acquired: false }

  let leaseLost = false
  let heartbeatRunning = false
  const heartbeat = setInterval(async () => {
    if (heartbeatRunning) return
    heartbeatRunning = true
    try {
      const now = new Date()
      const result = await collection.updateOne(
        { _id: key, owner },
        { $set: { expiresAt: new Date(now.getTime() + leaseMs), updatedAt: now } },
      )
      if (!result.matchedCount) leaseLost = true
    } catch {
      leaseLost = true
    } finally {
      heartbeatRunning = false
    }
  }, Math.max(1000, Math.floor(leaseMs / 3)))
  heartbeat.unref?.()

  try {
    const value = await task()
    if (leaseLost) throw new Error(`MongoDB lease lost while running scheduled task: ${key}`)
    return { acquired: true, value }
  } finally {
    clearInterval(heartbeat)
    await collection.deleteOne({ _id: key, owner }).catch(() => {})
  }
}

module.exports = { runWithLease }
