// // const mongoose = require("mongoose")
const crypto = require("crypto")
const { ErrorResponse } = require("../utils/errorResponse")
const asyncHandler = require("../middleware/asyncHandler")
const externalApiService = require("../services/externalApiService")
const Device = require("../models/Device") // Import the Device model
const SensorData = require("../models/SensorData") // Add SensorData model import
const sensorDataService = require("../services/sensorDataService")

// Helper function to normalize status values
const normalizeStatus = (status) => {
  if (!status) return "offline"
  
  const statusStr = status.toString().toLowerCase()
  
  // Map various status formats to our enum values
  switch (statusStr) {
    case "on":
    case "online":
    case "active":
    case "connected":
      return "online"
    case "off":
    case "offline":
    case "inactive":
    case "disconnected":
      return "offline"
    case "maintenance":
    case "repair":
    case "updating":
      return "maintenance"
    default:
      console.warn(`Unknown status value: ${status}, defaulting to offline`)
      return "offline"
  }
}

// @desc    Create new device
// @route   POST /api/devices
// @access  Private/Admin
const createDevice = asyncHandler(async (req, res, next) => {
  try {
    const {
      name,
      serialNumber,
      type,
      dataSource = "external_api",
      isTankCompatible = false,
      assignedToUser,
      tankType,
      location,
      gpsCoordinates,
      firmwareVersion,
      batteryLevel,
      parameters = {},
      metadata = {},
      installationDate,
      isActive = true,
    } = req.body

    // Enhanced validation for required fields
    if (!serialNumber || !name || !type) {
      return next(new ErrorResponse("Required fields: serialNumber, name, and type are missing.", 400))
    }
    if (!["external_api", "native"].includes(dataSource)) return next(new ErrorResponse("Invalid data source", 400))

    // Normalize the status value
    const normalizedStatus = "offline"
    console.log(`DeviceController: New device starts ${normalizedStatus}; connectivity is observation-derived`)

    // Check for duplicate serial number
    const existingDevice = await Device.findOne({ serialNumber })
    if (existingDevice) {
      return next(new ErrorResponse("Device with this serial number already exists", 400))
    }

    // Create a new device document with all fields
    const ingestKey = dataSource === "native" ? crypto.randomBytes(32).toString("hex") : null
    const ingestKeyHash = ingestKey ? crypto.createHash("sha256").update(ingestKey).digest("hex") : undefined
    const newDevice = new Device({
      name,
      serialNumber,
      type,
      dataSource,
      ingestKeyHash,
      status: normalizedStatus, // Use normalized status
      isTankCompatible,
      assignedToUser,
      tankType,
      location,
      gpsCoordinates,
      firmwareVersion,
      batteryLevel,
      parameters,
      metadata,
      installationDate,
      isActive,
      lastSeen: null,
      createdAt: new Date(),
    })

    // Save the new device to the database
    const device = await newDevice.save()
    const deviceResponse = device.toObject()
    delete deviceResponse.ingestKeyHash

    res.status(201).json({
      success: true,
      data: deviceResponse,
      ...(ingestKey ? { ingestKey } : {}),
      message: `Device with serial number ${serialNumber} created successfully.`,
    })
  } catch (error) {
    console.error("Error creating device:", error.message)
    
    // Handle Mongoose validation errors specifically
    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => err.message)
      return next(new ErrorResponse(`Validation failed: ${validationErrors.join(', ')}`, 400))
    }
    
    return next(new ErrorResponse(`Failed to create device: ${error.message}`, 500))
  }
})

const rotateDeviceIngestKey = asyncHandler(async (req, res, next) => {
  const device = await Device.findById(req.params.id)
  if (!device) return next(new ErrorResponse("Device not found", 404))
  if (device.dataSource !== "native") return next(new ErrorResponse("Direct ingestion is not enabled for this device", 400))
  const ingestKey = crypto.randomBytes(32).toString("hex")
  device.ingestKeyHash = crypto.createHash("sha256").update(ingestKey).digest("hex")
  await device.save()
  res.status(200).json({ success: true, ingestKey, message: "Device ingestion key rotated. Update the device configuration now." })
})

// @desc    Get all devices
// @route   GET /api/devices
// @access  Private
const getAllDevices = asyncHandler(async (req, res) => {
  const { search, sortBy = "name", sortOrder = "asc", status, type } = req.query
  const hasPagination = req.query.page !== undefined || req.query.limit !== undefined
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50))

  const query = req.user.role === "admin" ? {} : { assignedToUser: req.user._id }
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

  // Add search functionality
  if (search) {
    query.$or = [
      { name: { $regex: escapeRegex(search), $options: "i" } },
      { serialNumber: { $regex: escapeRegex(search), $options: "i" } },
      { type: { $regex: escapeRegex(search), $options: "i" } },
    ]
  }

  // Add status filter - normalize the status value
  if (status) {
    query.status = normalizeStatus(status)
  }

  // Add type filter
  if (type) {
    query.type = type
  }

  const allowedSortFields = new Set(["name", "serialNumber", "type", "status", "location", "createdAt", "lastSeen"])
  const sortOptions = { [allowedSortFields.has(sortBy) ? sortBy : "name"]: sortOrder === "desc" ? -1 : 1, _id: 1 }

  let deviceQuery = Device.find(query).select("-ingestKeyHash").populate("assignedToUser", "name email").sort(sortOptions)
  if (hasPagination) deviceQuery = deviceQuery.skip((page - 1) * pageSize).limit(pageSize)
  const [devices, total] = await Promise.all([
    deviceQuery.lean().maxTimeMS(15000),
    hasPagination ? Device.countDocuments(query).maxTimeMS(15000) : Promise.resolve(null),
  ])

  // Normalize status values in response
  const normalizedDevices = devices.map(device => ({
    ...device,
    status: normalizeStatus(device.status)
  }))

  res.status(200).json({
    success: true,
    count: normalizedDevices.length,
    ...(hasPagination ? { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } : {}),
    data: normalizedDevices,
  })
})

// @desc    Get single device
// @route   GET /api/devices/:id
// @access  Private
const getDeviceById = asyncHandler(async (req, res) => {
  const device = await Device.findById(req.params.id)
    .populate("assignedToUser", "name email")
    .populate("tankType")

  if (!device) {
    return res.status(404).json({
      success: false,
      message: "Device not found",
    })
  }

  if (req.user.role !== "admin" && String(device.assignedToUser?._id || device.assignedToUser) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: "You are not assigned to this device" })
  }

  // Normalize status in response
  const deviceData = {
    ...device.toObject(),
    status: normalizeStatus(device.status)
  }

  res.status(200).json({
    success: true,
    data: deviceData,
  })
})

// @desc    Update device
// @route   PUT /api/devices/:id
// @access  Private/Admin
const updateDevice = asyncHandler(async (req, res, next) => {
  try {
    const { id } = req.params
    const updateData = req.body
    delete updateData.ingestKeyHash
    delete updateData.dataSource

    // Basic validation
    if (!id) {
      return next(new ErrorResponse("Device ID is required", 400))
    }

    // Find the device first
    let device = await Device.findById(id)
    if (!device) {
      return next(new ErrorResponse(`Device not found with ID of ${id}`, 404))
    }

    // Normalize status value if it's being updated
    if (updateData.status) {
      updateData.status = normalizeStatus(updateData.status)
      console.log(`DeviceController: Status normalized from '${req.body.status}' to '${updateData.status}'`)
    }

    // Validate status against enum values
    // Connectivity is derived from telemetry/status observations; only maintenance is operator-set.
    const validStatuses = ["offline", "maintenance"]
    if (updateData.status && !validStatuses.includes(updateData.status)) {
      return next(new ErrorResponse("Connectivity status is system-derived; only maintenance mode can be changed manually.", 400))
    }

    // Check for duplicate serial number if it's being updated
    if (updateData.serialNumber && updateData.serialNumber !== device.serialNumber) {
      const existingDevice = await Device.findOne({
        serialNumber: updateData.serialNumber,
        _id: { $ne: id },
      })

      if (existingDevice) {
        return next(new ErrorResponse("Device with this serial number already exists", 400))
      }
    }

    // Update the device
    device = await Device.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    })

    res.status(200).json({
      success: true,
      data: device,
      message: `Device ${device.serialNumber} updated successfully.`,
    })
  } catch (error) {
    console.error("Error updating device:", error.message)
    
    // Handle Mongoose validation errors specifically
    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => err.message)
      return next(new ErrorResponse(`Validation failed: ${validationErrors.join(', ')}`, 400))
    }
    
    return next(new ErrorResponse(`Failed to update device: ${error.message}`, 500))
  }
})

// @desc    Delete device
// @route   DELETE /api/devices/:id
// @access  Private/Admin
const deleteDevice = asyncHandler(async (req, res, next) => {
  try {
    const { id } = req.params

    // Basic validation
    if (!id) {
      return next(new ErrorResponse("Device ID is required", 400))
    }

    // Find the device first
    const device = await Device.findById(id)
    if (!device) {
      return next(new ErrorResponse(`Device not found with ID of ${id}`, 404))
    }

    // Delete the device
    await Device.findByIdAndDelete(id)

    res.status(200).json({
      success: true,
      message: `Device ${device.serialNumber} deleted successfully.`,
    })
  } catch (error) {
    console.error("Error deleting device:", error.message)
    return next(new ErrorResponse(`Failed to delete device: ${error.message}`, 500))
  }
})

// @desc    Get devices assigned to current user
// @route   GET /api/devices/my-devices
// @access  Private
const getMyDevices = asyncHandler(async (req, res) => {
  const hasPagination = req.query.page !== undefined || req.query.limit !== undefined
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50))
  const filter = { assignedToUser: req.user._id }
  if (req.query.search) {
    const escaped = req.query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    filter.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { serialNumber: { $regex: escaped, $options: "i" } },
      { type: { $regex: escaped, $options: "i" } },
    ]
  }
  if (req.query.type) filter.type = req.query.type
  if (req.query.status) filter.status = normalizeStatus(req.query.status)
  let query = Device.find(filter).select("-ingestKeyHash").populate("assignedToUser", "name email").sort({ createdAt: -1, _id: 1 })
  if (hasPagination) query = query.skip((page - 1) * pageSize).limit(pageSize)
  const [devices, total] = await Promise.all([
    query.maxTimeMS(15000),
    hasPagination ? Device.countDocuments(filter).maxTimeMS(15000) : Promise.resolve(null),
  ])
  const data = devices.map((device) => ({ ...device.toObject(), status: normalizeStatus(device.status) }))
  res.status(200).json({
    success: true,
    count: data.length,
    ...(hasPagination ? { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } : {}),
    data,
  })
})
// @desc    Get unassigned devices
// @route   GET /api/devices/unassigned
// @access  Private/Admin
const getUnassignedDevices = asyncHandler(async (req, res) => {
  const devices = await Device.find({ assignedToUser: null })

  // Normalize status values in response
  const normalizedDevices = devices.map(device => ({
    ...device.toObject(),
    status: normalizeStatus(device.status)
  }))

  res.status(200).json({
    success: true,
    count: normalizedDevices.length,
    data: normalizedDevices,
  })
})

// @desc    Get tank capable devices
// @route   GET /api/devices/tank-capable
// @access  Private
const getTankCapableDevices = asyncHandler(async (req, res) => {
  const query = { isTankCompatible: true }
  if (req.user.role !== "admin") query.assignedToUser = req.user._id
  const devices = await Device.find(query).populate("assignedToUser", "name email")

  // Normalize status values in response
  const normalizedDevices = devices.map(device => ({
    ...device.toObject(),
    status: normalizeStatus(device.status)
  }))

  res.status(200).json({
    success: true,
    count: normalizedDevices.length,
    data: normalizedDevices,
  })
})

// @desc    Get device statistics
// @route   GET /api/devices/stats
// @access  Private/Admin
const getDeviceStats = asyncHandler(async (req, res) => {
  const totalDevices = await Device.countDocuments()
  const activeDevices = await Device.countDocuments({ status: "online" })
  const inactiveDevices = await Device.countDocuments({ status: "offline" })
  const maintenanceDevices = await Device.countDocuments({ status: "maintenance" })
  const assignedDevices = await Device.countDocuments({ assignedToUser: { $ne: null } })
  const unassignedDevices = await Device.countDocuments({ assignedToUser: null })

  // Get device types count
  const deviceTypes = await Device.aggregate([
    {
      $group: {
        _id: "$type",
        count: { $sum: 1 },
      },
    },
  ])

  res.status(200).json({
    success: true,
    data: {
      total: totalDevices,
      online: activeDevices,
      offline: inactiveDevices,
      maintenance: maintenanceDevices,
      assigned: assignedDevices,
      unassigned: unassignedDevices,
      byType: deviceTypes,
    },
  })
})

// FIXED: Implement the missing latest sensor data endpoint
// @desc    Get latest sensor data for device by serial number
// @route   GET /api/devices/sensor-data/latest/:serialNumber
// @access  Private
const getLatestSensorDataForDevice = asyncHandler(async (req, res, next) => {
  try {
    const serialNumber = req.params.serialNumber || req.params.deviceId;
    const { deviceType } = req.query;

    if (!serialNumber) {
      return next(new ErrorResponse("Serial number is required", 400));
    }

    // Find the device by serial number
    const device = await Device.findOne({ serialNumber });
    if (!device) {
      return next(new ErrorResponse(`Device not found with serial number: ${serialNumber}`, 404));
    }
    if (req.user.role !== "admin" && String(device.assignedToUser) !== String(req.user._id)) {
      return next(new ErrorResponse("You are not assigned to this device", 403));
    }

    const latestReading = await sensorDataService.getLatestForDevice(device);

    if (!latestReading) {
      return res.status(200).json({
        success: true,
        data: { deviceNumber: device.serialNumber, deviceType: device.type, timestamp: null, values: {} },
        message: `No sensor data found for device ${serialNumber}`,
        source: device.dataSource === "native" ? "native_database" : "external_api_mirror"
      });
    }

    res.status(200).json({
      success: true,
      data: { ...latestReading, serialNumber: device.serialNumber },
      source: latestReading.source,
      timestamp: latestReading.timestamp
    });

  } catch (error) {
    console.error("Error fetching latest sensor data:", error);
    return next(new ErrorResponse(`Failed to fetch latest sensor data: ${error.message}`, 500));
  }
});

// Placeholder functions for other operations that might need external API integration
const linkDeviceToTank = asyncHandler(async (req, res) => {
  res.status(501).json({
    success: false,
    message: "Tank linking isn’t available yet. Please contact your administrator.",
  })
})

const unlinkDeviceFromTank = asyncHandler(async (req, res) => {
  res.status(501).json({
    success: false,
    message: "Tank unlinking isn’t available yet. Please contact your administrator.",
  })
})

const triggerVolumeProcessingForDevice = asyncHandler(async (req, res) => {
  res.status(501).json({
    success: false,
    message: "Volume processing isn’t available yet. Please contact your administrator.",
  })
})

const getMyDevicesSensorData = asyncHandler(async (req, res) => {
  const devices = await Device.find({ assignedToUser: req.user._id }).lean()
  const readings = await sensorDataService.getLatestForDevices(devices)
  res.status(200).json({ success: true, count: devices.length, source: "local_database", devices: devices.map((device, index) => ({ ...device, deviceNumber: device.serialNumber, deviceType: readings[index]?.deviceType || device.type, latestReading: readings[index], lastSeen: readings[index]?.timestamp || device.lastSeen || null })) })
})

const getDeviceHistory = asyncHandler(async (req, res) => {
  const identifier = req.params.deviceId
  const device = /^[a-f\d]{24}$/i.test(identifier) ? await Device.findById(identifier).lean() : await Device.findOne({ serialNumber: identifier }).lean()
  if (!device) return res.status(404).json({ success: false, message: "Device not found" })
  if (req.user.role !== "admin" && String(device.assignedToUser) !== String(req.user._id)) return res.status(403).json({ success: false, message: "You are not assigned to this device" })
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 500, 1), 5000)
  const filter = { deviceId: device._id }
  if (req.query.from || req.query.to) {
    const from = req.query.from ? new Date(req.query.from) : new Date(0)
    const to = req.query.to ? new Date(req.query.to) : new Date()
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return res.status(400).json({ success: false, message: "Invalid date range" })
    filter.timestamp = { $gte: from, $lte: to }
  }
  const rows = await SensorData.find(filter).sort({ timestamp: -1 }).limit(limit).lean()
  const data = rows.map((row) => sensorDataService.normalizeStoredReading(row, device))
  res.status(200).json({ success: true, deviceNumber: device.serialNumber, deviceType: data[0]?.deviceType || device.type, count: data.length, data, source: "local_database" })
})

const getAllDevicesSensorData = asyncHandler(async (req, res) => {
  const devices = await Device.find().lean()
  const readings = await sensorDataService.getLatestForDevices(devices)
  res.status(200).json({ success: true, count: devices.length, source: "local_database", devices: devices.map((device, index) => ({ ...device, deviceNumber: device.serialNumber, deviceType: readings[index]?.deviceType || device.type, latestReading: readings[index], lastSeen: readings[index]?.timestamp || device.lastSeen || null })) })
})

const getDeviceStatus = asyncHandler(async (req, res) => {
  try {
    const serialNumber = req.params.serialNumber || req.params.deviceId;
    const { includeDetails = false } = req.query;

    // If serialNumber is provided, get status for specific device
    if (serialNumber) {
      const device = await Device.findOne({ serialNumber })
        .select('name serialNumber type status lastSeen lastStatusCheck batteryLevel signalStrength firmware location assignedToUser')
        .lean();

      if (!device) {
        return res.status(404).json({
          success: false,
          message: `Device not found with serial number: ${serialNumber}`,
        });
      }
      if (req.user.role !== "admin" && String(device.assignedToUser) !== String(req.user._id)) {
        return res.status(403).json({ success: false, message: "You are not assigned to this device" })
      }

      // Normalize status
      const deviceStatus = {
        serialNumber: device.serialNumber,
        name: device.name,
        type: device.type,
        status: normalizeStatus(device.status),
        lastSeen: device.lastSeen,
        lastStatusCheck: device.lastStatusCheck,
      };

      // Include additional details if requested
      if (includeDetails === 'true') {
        deviceStatus.batteryLevel = device.batteryLevel;
        deviceStatus.signalStrength = device.signalStrength;
        deviceStatus.firmware = device.firmware;
        deviceStatus.location = device.location;
      }

      return res.status(200).json({
        success: true,
        data: deviceStatus,
        source: "local_database",
        lastUpdated: device.lastStatusCheck,
      });
    }

    // If no serialNumber provided, get status for all devices
    const devices = await Device.find(req.user.role === "admin" ? {} : { assignedToUser: req.user._id })
      .select('name serialNumber type status lastSeen lastStatusCheck batteryLevel signalStrength firmware location assignedToUser')
      .lean();

    const deviceStatuses = devices.map(device => {
      const deviceStatus = {
        serialNumber: device.serialNumber,
        name: device.name,
        type: device.type,
        status: normalizeStatus(device.status),
        lastSeen: device.lastSeen,
        lastStatusCheck: device.lastStatusCheck,
      };

      // Include additional details if requested
      if (includeDetails === 'true') {
        deviceStatus.batteryLevel = device.batteryLevel;
        deviceStatus.signalStrength = device.signalStrength;
        deviceStatus.firmware = device.firmware;
        deviceStatus.location = device.location;
      }

      return deviceStatus;
    });

    // Calculate summary statistics
    const summary = {
      total: devices.length,
      online: devices.filter(d => normalizeStatus(d.status) === 'online').length,
      offline: devices.filter(d => normalizeStatus(d.status) === 'offline').length,
      maintenance: devices.filter(d => normalizeStatus(d.status) === 'maintenance').length,
      unknown: devices.filter(d => normalizeStatus(d.status) === 'unknown').length,
    };

    res.status(200).json({
      success: true,
      data: deviceStatuses,
      summary,
      source: "local_database",
      count: devices.length,
    });

  } catch (error) {
    console.error("Error fetching device status:", error);
    return next(new ErrorResponse(`Failed to fetch device status: ${error.message}`, 500));
  }
})
// @desc    Get device status by serial number
// @route   GET /api/devices/status/:serialNumber
// @access  Private
const getDeviceStatusBySerial = asyncHandler(async (req, res, next) => {
  try {
    const { serialNumber } = req.params;
    const { includeDetails = false } = req.query;

    if (!serialNumber) {
      return next(new ErrorResponse("Serial number is required", 400));
    }

    const device = await Device.findOne({ serialNumber })
      .select('name serialNumber type status lastSeen lastStatusCheck batteryLevel signalStrength firmware location')
      .lean();

    if (!device) {
      return res.status(404).json({
        success: false,
        message: `Device not found with serial number: ${serialNumber}`,
      });
    }
    if (req.user.role !== "admin" && String(device.assignedToUser) !== String(req.user._id)) {
      return next(new ErrorResponse("You are not assigned to this device", 403));
    }

    // Build response object
    const deviceStatus = {
      serialNumber: device.serialNumber,
      name: device.name,
      type: device.type,
      status: normalizeStatus(device.status),
      lastSeen: device.lastSeen,
      lastStatusCheck: device.lastStatusCheck,
    };

    // Include additional details if requested
    if (includeDetails === 'true') {
      deviceStatus.batteryLevel = device.batteryLevel;
      deviceStatus.signalStrength = device.signalStrength;
      deviceStatus.firmware = device.firmware;
      deviceStatus.location = device.location;
    }

    // Calculate how fresh the status is
    const statusAge = device.lastStatusCheck 
      ? Math.floor((new Date() - new Date(device.lastStatusCheck)) / 1000) 
      : null;

    res.status(200).json({
      success: true,
      data: deviceStatus,
      source: "local_database",
      lastUpdated: device.lastStatusCheck,
      statusAgeSeconds: statusAge,
      message: `Status retrieved from local cache${statusAge ? ` (${statusAge}s old)` : ''}`,
    });

  } catch (error) {
    console.error("Error fetching device status by serial:", error);
    return next(new ErrorResponse(`Failed to fetch device status: ${error.message}`, 500));
  }
});

// @desc    Get all devices status summary
// @route   GET /api/devices/status
// @access  Private
const getAllDevicesStatus = asyncHandler(async (req, res, next) => {
  try {
    const { includeDetails = false, status } = req.query;

    // Build query filter
    const query = {};
    if (status) {
      query.status = normalizeStatus(status);
    }

    const devices = await Device.find(query)
      .select('name serialNumber type status lastSeen lastStatusCheck batteryLevel signalStrength firmware location')
      .lean();

    const deviceStatuses = devices.map(device => {
      const deviceStatus = {
        serialNumber: device.serialNumber,
        name: device.name,
        type: device.type,
        status: normalizeStatus(device.status),
        lastSeen: device.lastSeen,
        lastStatusCheck: device.lastStatusCheck,
      };

      // Include additional details if requested
      if (includeDetails === 'true') {
        deviceStatus.batteryLevel = device.batteryLevel;
        deviceStatus.signalStrength = device.signalStrength;
        deviceStatus.firmware = device.firmware;
        deviceStatus.location = device.location;
      }

      return deviceStatus;
    });

    // Calculate summary statistics
    const summary = {
      total: devices.length,
      online: devices.filter(d => normalizeStatus(d.status) === 'online').length,
      offline: devices.filter(d => normalizeStatus(d.status) === 'offline').length,
      maintenance: devices.filter(d => normalizeStatus(d.status) === 'maintenance').length,
      unknown: devices.filter(d => normalizeStatus(d.status) === 'unknown').length,
    };

    // Calculate average status age
    const statusAges = devices
      .filter(d => d.lastStatusCheck)
      .map(d => Math.floor((new Date() - new Date(d.lastStatusCheck)) / 1000));
    
    const avgStatusAge = statusAges.length > 0 
      ? Math.floor(statusAges.reduce((a, b) => a + b, 0) / statusAges.length)
      : null;

    res.status(200).json({
      success: true,
      data: deviceStatuses,
      summary,
      source: "local_database",
      count: devices.length,
      averageStatusAgeSeconds: avgStatusAge,
      message: "Device statuses retrieved from local cache",
    });

  } catch (error) {
    console.error("Error fetching all devices status:", error);
    return next(new ErrorResponse(`Failed to fetch devices status: ${error.message}`, 500));
  }
});

const getDeviceAnalytics = asyncHandler(async (req, res) => {
  res.status(501).json({
    success: false,
    message: "Device analytics isn’t available yet. Please try again later.",
  })
})

module.exports = {
  createDevice,
  rotateDeviceIngestKey,
  getAllDevices,
  getDeviceById,
  updateDevice,
  deleteDevice,
  linkDeviceToTank,
  unlinkDeviceFromTank,
  triggerVolumeProcessingForDevice,
  getMyDevices,
  getUnassignedDevices,
  getTankCapableDevices,
  getAllDevicesSensorData,
  getMyDevicesSensorData,
  getLatestSensorDataForDevice, // FIXED: Now properly implemented
  getDeviceHistory,
  getDeviceStats,
  getDeviceStatus,
  getDeviceStatusBySerial,
  getAllDevicesStatus,
  getDeviceAnalytics,
}
