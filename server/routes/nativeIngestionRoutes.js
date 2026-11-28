const express = require("express")
const authenticateDevice = require("../middleware/deviceIngestAuth")
const authenticateGateway = require("../middleware/gatewayIngestAuth")
const { ingestReading } = require("../controllers/nativeIngestionController")
const { ingestRawFrame } = require("../controllers/nativeRawFrameController")

const router = express.Router()
router.post("/readings", authenticateDevice, ingestReading)
router.post("/raw-hex", authenticateGateway, ingestRawFrame)

module.exports = router
