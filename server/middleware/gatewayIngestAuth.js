const crypto = require("crypto")

const authenticateGateway = (req, res, next) => {
  if (process.env.NODE_ENV === "production" && !req.secure) {
    return res.status(426).json({ success: false, message: "Gateway readings must be forwarded over HTTPS" })
  }
  const configuredKey = process.env.DEVICE_INGEST_GATEWAY_KEY
  if (!configuredKey) return res.status(503).json({ success: false, message: "Gateway ingestion is not configured" })

  const match = String(req.get("Authorization") || "").match(/^Gateway\s+(.+)$/i)
  if (!match) return res.status(401).json({ success: false, message: "Gateway authentication required" })

  const expected = crypto.createHash("sha256").update(configuredKey).digest()
  const supplied = crypto.createHash("sha256").update(match[1]).digest()
  if (!crypto.timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: "Invalid gateway credentials" })
  }
  return next()
}

module.exports = authenticateGateway
