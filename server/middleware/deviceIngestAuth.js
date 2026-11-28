const crypto = require("crypto")
const Device = require("../models/Device")

const authenticateDevice = async (req, res, next) => {
  if (process.env.NODE_ENV === "production" && !req.secure) {
    return res.status(426).json({ success: false, message: "Device readings must be sent over HTTPS" })
  }
  const match = String(req.get("Authorization") || "").match(/^Device\s+([a-f\d]{64})$/i)
  if (!match) return res.status(401).json({ success: false, message: "Device authentication required" })

  try {
    const ingestKeyHash = crypto.createHash("sha256").update(match[1]).digest("hex")
    const device = await Device.findOne({ ingestKeyHash, dataSource: "native", isActive: true })
    if (!device) return res.status(401).json({ success: false, message: "Invalid device credentials" })
    req.ingestDevice = device
    return next()
  } catch (error) {
    return next(error)
  }
}

module.exports = authenticateDevice
