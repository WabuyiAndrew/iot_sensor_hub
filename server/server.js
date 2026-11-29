require("dotenv").config()
const express = require("express")
const cors = require("cors")
const cookieParser = require("cookie-parser")
const morgan = require("morgan")
const helmet = require("helmet")
const compression = require("compression")
const rateLimit = require("express-rate-limit")
require("colors")
const mongoose = require("mongoose")
const WebSocket = require("ws")
const jwt = require("jsonwebtoken")
const winston = require("winston")

// Import existing middleware and routes
const { queryOptimizationMiddleware, addQueryHints, queryCacheMiddleware } = require("./middleware/queryOptimization")
const errorHandler = require("./middleware/error")
const userRoutes = require("./routes/userRoutes")
const deviceRoutes = require("./routes/deviceRoutes")
const nativeIngestionRoutes = require("./routes/nativeIngestionRoutes")
const tankTypeRoutes = require("./routes/tankTypeRoutes")
const sensorRoutes = require("./routes/sensorRoutes")
const blogRoutes = require("./routes/blogRoutes")
const volumeHistoryRoutes = require("./routes/volumeHistoryRoutes")
const alertRoutes = require("./routes/alertRoutes")
const alertThresholdRoutes = require("./routes/alertThresholdRoutes")
const proxyRoutes = require("./routes/proxyRoutes")
const contactRoutes = require("./routes/contactRoutes")
const { userAuthMiddleware, authorizeRoles } = require("./middleware/AuthMiddleware")

// Import models
const User = require("./models/user")
const SensorData = require("./models/SensorData")
const Device = require("./models/Device")
const TankType = require("./models/tankType")
const TankVolumeHistory = require("./models/TankVolumeHistory")
const Alert = require("./models/Alert")
const Analytics = require("./models/Analytics")

// Import controllers and services
const { processTankVolumeReading } = require("./services/volumeProcessor")

// Import scheduler functions with better error handling
let schedulerFunctions = null
try {
  schedulerFunctions = require('./tasks/ingestionScheduler')
} catch (scheduleError) {
  console.warn('⚠️ [Scheduler] Scheduler functions not available:', scheduleError.message.yellow)
  // Create safe fallback functions
  schedulerFunctions = {
    startIngestionScheduler: () => console.warn('⚠️ [Scheduler] Not available'.yellow),
    stopIngestionScheduler: () => console.warn('⚠️ [Scheduler] Not available'.yellow),
    getSchedulerStatus: () => ({ isRunning: false, error: 'Scheduler not available' }),
    processRawSensorData: async () => console.warn('⚠️ [Scheduler] Not available'.yellow),
    cleanupOldData: async () => console.warn('⚠️ [Scheduler] Not available'.yellow),
    generateDailySummary: async () => console.warn('⚠️ [Scheduler] Not available'.yellow)
  }
}

// Enhanced logging setup
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp({ format: 'HH:mm:ss' }),
        winston.format.colorize({ all: true }),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          return `${timestamp} ${level}: ${message}${metaStr}`;
        })
      )
    })
  ]
});

// Global state tracking with better management
let isServerReady = false
let isDatabaseConnected = false
let isSchedulerInitialized = false
let changeStreamsActive = false
let isConnecting = false
let connectionAttempts = 0
let lastConnectionAttempt = 0
let optimizationCompleted = false
const systemStatsCache = { expiresAt: 0, value: null, pending: null }

const getSystemStatsSnapshot = async () => {
  if (systemStatsCache.value && Date.now() < systemStatsCache.expiresAt) return systemStatsCache.value
  if (systemStatsCache.pending) return systemStatsCache.pending

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  systemStatsCache.pending = SensorData.aggregate([
    { $match: { timestamp: { $gte: since } } },
    {
      $group: {
        _id: null,
        totalRawReadings: { $sum: 1 },
        errorReadings: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$error_code", 0] }, 0] }, 1, 0] } },
        devices: { $addToSet: "$deviceId" },
        sensorTypes: { $addToSet: "$sensorType" },
        avgTemperature: { $avg: "$temperature" },
        avgHumidity: { $avg: "$humidity" },
      },
    },
    {
      $project: {
        _id: 0,
        totalRawReadings: 1,
        uniqueDeviceCount: { $size: { $setDifference: ["$devices", [null]] } },
        uniqueSensorTypeCount: { $size: { $setDifference: ["$sensorTypes", [null]] } },
        errorRate: {
          $cond: [
            { $gt: ["$totalRawReadings", 0] },
            { $divide: ["$errorReadings", "$totalRawReadings"] },
            0,
          ],
        },
        avgTemperature: 1,
        avgHumidity: 1,
      },
    },
  ]).option({ maxTimeMS: 15000 }).then(([stats]) => {
    const value = {
      totalRawReadings: stats?.totalRawReadings || 0,
      uniqueDeviceCount: stats?.uniqueDeviceCount || 0,
      uniqueSensorTypeCount: stats?.uniqueSensorTypeCount || 0,
      errorRate: stats?.errorRate || 0,
      avgTemperature: stats?.avgTemperature ?? null,
      avgHumidity: stats?.avgHumidity ?? null,
      timestamp: new Date().toISOString(),
    }
    systemStatsCache.value = value
    systemStatsCache.expiresAt = Date.now() + 15000
    return value
  }).finally(() => {
    systemStatsCache.pending = null
  })

  return systemStatsCache.pending
}

const app = express()
app.set("trust proxy", 1)
const allowedClientOrigins = [
  ...(process.env.CLIENT_URL || "").split(",").map((value) => value.trim()).filter(Boolean),
  "https://bonaa.onrender.com", "https://bonaa.com",
  "http://localhost:3000", "http://localhost:3001", "http://localhost:3002",
]

let limiterNamespace = 0
const createMongoRateLimitStore = (namespace) => {
  const collectionName = "api_rate_limit_buckets"
  return {
    // express-rate-limit must distinguish these store instances. Endpoint-specific
    // limits and the global API limit both process the same request and IP.
    localKeys: true,
    windowMs: 15 * 60 * 1000,
    async init(options) {
      this.windowMs = options.windowMs
      try { await mongoose.connection.collection(collectionName).createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 }) } catch (error) {
        logger.warn("Could not initialize rate-limit TTL index", { message: error.message })
      }
    },
    async increment(key) {
      const now = new Date()
      const resetAt = new Date(now.getTime() + this.windowMs)
      const bucketId = `${namespace}:${key}`
      const result = await mongoose.connection.collection(collectionName).findOneAndUpdate(
        { _id: bucketId },
        [{ $set: {
          hits: { $cond: [{ $gt: ["$resetAt", now] }, { $add: [{ $ifNull: ["$hits", 0] }, 1] }, 1] },
          resetAt: { $cond: [{ $gt: ["$resetAt", now] }, "$resetAt", resetAt] },
        } }],
        { upsert: true, returnDocument: "after" },
      )
      const bucket = result.value || result
      return { totalHits: bucket.hits, resetTime: bucket.resetAt }
    },
    async decrement(key) {
      await mongoose.connection.collection(collectionName).updateOne(
        { _id: `${namespace}:${key}` },
        [{ $set: { hits: { $max: [0, { $subtract: ["$hits", 1] }] } } }],
      )
    },
    async resetKey(key) {
      await mongoose.connection.collection(collectionName).deleteOne({ _id: `${namespace}:${key}` })
    },
  }
}

// Apply CORS before rate limits and response caches so early responses,
// including cached API responses, retain the required CORS headers.
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true)
      const isAllowed = allowedClientOrigins.some((allowed) => {
        if (typeof allowed === "string") return allowed === origin
        if (allowed instanceof RegExp) return allowed.test(origin)
        return false
      })
      if (isAllowed) {
        callback(null, true)
      } else {
        logger.warn('CORS blocked origin', { origin })
        callback(new Error("Not allowed by CORS"))
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-request-id", "x-device-id"],
    exposedHeaders: ["x-total-count", "x-page-count", "x-request-id"],
  }),
)

// Validate cookie-authenticated writes to prevent cross-site request forgery.
app.use((req, res, next) => {
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method)
  const hasSessionCookie = (req.headers.cookie || "").includes("bonaa_session=")
  const origin = req.get("Origin")
  if (isWrite && hasSessionCookie && (!origin || !allowedClientOrigins.includes(origin))) {
    return res.status(403).json({ success: false, message: "This website isn’t allowed to make that change. Contact support if you think this is a mistake." })
  }
  next()
})

// Increase EventEmitter limits to prevent memory leak warnings
require('events').EventEmitter.defaultMaxListeners = 20
mongoose.connection.setMaxListeners(20)

// Optimized rate limiting with connection throttling
const createRateLimit = (windowMs, max, message, options = {}) => {
  if (process.env.NODE_ENV === "development") {
    return (req, res, next) => next()
  }
  return rateLimit({
    windowMs,
    max,
    store: createMongoRateLimitStore(`limiter-${++limiterNamespace}`),
    ...options,
    message: { error: message, retryAfter: Math.ceil(windowMs / 1000) },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logger.warn('Rate limit exceeded', { ip: req.ip, path: req.path });
      res.status(429).json({
        success: false,
        message: "Too many requests. Please wait a moment and try again.",
        error: "Too many requests. Please wait a moment and try again.",
        retryAfter: Math.ceil(windowMs / 1000),
      })
    },
  })
}

// Apply rate limits
app.use("/api/ingest", createRateLimit(60 * 1000, 1000, "Too many device readings"))
app.use("/api/users/login", createRateLimit(15 * 60 * 1000, 10, "Too many login attempts", { skipSuccessfulRequests: true }))
app.use("/api/users/forgot-password", createRateLimit(15 * 60 * 1000, 5, "Too many password reset requests"))
app.use("/api/users/reset-password", createRateLimit(15 * 60 * 1000, 10, "Too many password reset attempts"))
app.use("/api/contact", createRateLimit(15 * 60 * 1000, 5, "Too many contact requests"))
app.use("/api/contact", contactRoutes)
app.use("/api/users/profile", createRateLimit(60 * 1000, 60, "Too many profile requests"))
app.use("/api/proxy", createRateLimit(60 * 1000, 100, "Too many proxy requests"))
app.use("/api/", createRateLimit(15 * 60 * 1000, 1200, "Too many API requests"))

// Enhanced mongoose configuration
mongoose.set("strictQuery", false)
mongoose.set("strictPopulate", false)

const maxPoolSize = Math.max(5, Number.parseInt(process.env.MONGODB_MAX_POOL_SIZE, 10) || 20)
const configuredMinPoolSize = Number.parseInt(process.env.MONGODB_MIN_POOL_SIZE, 10)
const minPoolSize = Math.min(maxPoolSize, Number.isFinite(configuredMinPoolSize) ? Math.max(0, configuredMinPoolSize) : 2)
const mongooseOptions = {
  // Tune per process. Size this against the MongoDB connection budget when
  // deploying multiple API and worker replicas.
  maxPoolSize,
  minPoolSize,
  serverSelectionTimeoutMS: 10000, // Reduced timeout
  socketTimeoutMS: 30000,
  connectTimeoutMS: 10000,
  bufferCommands: false,
  maxIdleTimeMS: 30000,
  retryWrites: true,
  retryReads: true,
  readPreference: "primaryPreferred",
  maxConnecting: Math.max(2, Number.parseInt(process.env.MONGODB_MAX_CONNECTING, 10) || 4),
  heartbeatFrequencyMS: 30000, // Increased heartbeat interval
}

// Add query timeout plugin
mongoose.plugin((schema) => {
  schema.pre(/^find/, function () {
    if (this.getOptions().maxTimeMS == null) this.maxTimeMS(8000)
  })
  schema.pre("save", function () {
    this.maxTimeMS(8000)
  })
  schema.pre("updateOne", function () {
    this.maxTimeMS(8000)
  })
  schema.pre("updateMany", function () {
    this.maxTimeMS(8000)
  })
})

// Robust database optimization function
const optimizeDatabase = async () => {
  if (optimizationCompleted) return

  try {
    console.log("🔧 [Database] Starting optimization...".blue)
    
    // Wait for stable connection
    if (mongoose.connection.readyState !== 1) {
      console.log("⚠️ [Database] Waiting for stable connection...".yellow)
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Connection timeout during optimization'))
        }, 15000)
        
        const checkConnection = () => {
          if (mongoose.connection.readyState === 1) {
            clearTimeout(timeout)
            resolve()
          } else {
            setTimeout(checkConnection, 1000)
          }
        }
        checkConnection()
      })
    }

    const db = mongoose.connection.db

    // Helper function to create index safely
    const createIndexSafely = async (collection, indexSpec, options = {}) => {
      try {
        await db.collection(collection).createIndex(indexSpec, { ...options, background: true })
      } catch (error) {
        if (error.code === 86 || error.code === 11000) {
          return
        } else {
          logger.warn("Database index could not be created", { collection, error: error.message })
        }
      }
    }

    // Essential indexes only
    const criticalIndexes = [
      ['users', { emailid: 1 }, { unique: true }],
      ['devices', { serialNumber: 1 }, { unique: true }],
      ['devices', { assignedToUser: 1, status: 1 }],
      ['sensordatas', { deviceId: 1, timestamp: -1 }],
      ['sensordatas', { timestamp: -1 }],
      ['alerts', { status: 1, timestamp: -1 }],
    ]

    // Create critical indexes first
    for (const [collection, indexSpec, options] of criticalIndexes) {
      await createIndexSafely(collection, indexSpec, options)
    }

    optimizationCompleted = true
    console.log("✅ [Database] Critical indexes created successfully".green)
  } catch (error) {
    logger.error('Database optimization failed', { error: error.message })
    // Don't throw - let the app continue without optimization
  }
}

// Robust connection with proper state management
const connectWithRetry = async () => {
  // Prevent multiple concurrent connection attempts
  if (isConnecting) {
    console.log("🔄 [Database] Connection already in progress, skipping...".yellow)
    return
  }

  // Rate limit connection attempts
  const now = Date.now()
  if (now - lastConnectionAttempt < 5000) {
    console.log("🔄 [Database] Rate limiting connection attempts...".yellow)
    return
  }

  lastConnectionAttempt = now
  isConnecting = true
  connectionAttempts++

  const maxRetries = 3 // Reduced max retries
  
  try {
    const mongoURI = process.env.MONGODB_URI || process.env.MONGO_URI
    
    if (!mongoURI) {
      throw new Error('MongoDB URI not provided in environment variables')
    }

    // Close existing connection cleanly
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close()
      await new Promise(resolve => setTimeout(resolve, 1000)) // Wait for cleanup
    }

    await mongoose.connect(mongoURI, mongooseOptions)
    
    // Wait for connection to be fully established
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Connection verification timeout')), 5000)
      
      if (mongoose.connection.readyState === 1) {
        clearTimeout(timeout)
        resolve()
      } else {
        mongoose.connection.once('connected', () => {
          clearTimeout(timeout)
          resolve()
        })
      }
    })

    isDatabaseConnected = true
    isConnecting = false
    connectionAttempts = 0
    

    // Optimize database after stable connection
    setTimeout(async () => {
      if (isDatabaseConnected && mongoose.connection.readyState === 1) {
        await optimizeDatabase()
        
        // Setup change streams after optimization
        setTimeout(() => {
          if (isDatabaseConnected) {
            setupChangeStreams()
          }
        }, 2000)

        // Initialize scheduler after everything is ready
        setTimeout(() => {
          if (isDatabaseConnected && schedulerFunctions) {
            initializeScheduler()
          }
        }, 5000)
      }
    }, 3000)

  } catch (err) {
    isDatabaseConnected = false
    isConnecting = false
    
    logger.error('MongoDB connection failed', { error: err.message, attempt: connectionAttempts })

    if (connectionAttempts < maxRetries) {
      const retryDelay = Math.min(10000 * connectionAttempts, 30000) // Progressive backoff
      logger.warn("Retrying MongoDB connection", { retryDelayMs: retryDelay, attempt: connectionAttempts, maxRetries })
      setTimeout(() => {
        if (!isDatabaseConnected) {
          connectWithRetry()
        }
      }, retryDelay)
    } else {
      logger.error("MongoDB retry limit reached; server remains available for health checks", { maxRetries })
      connectionAttempts = 0 // Reset for future attempts
    }
  }
}

// Initialize scheduler with proper error handling
const initializeScheduler = () => {
  if (isSchedulerInitialized) return

  try {
    if (schedulerFunctions && typeof schedulerFunctions.startIngestionScheduler === 'function') {
      schedulerFunctions.startIngestionScheduler()
      isSchedulerInitialized = true
    }
  } catch (schedulerError) {
    logger.error('Failed to initialize scheduler', { error: schedulerError.message })
  }
}

// Enhanced mongoose event handlers with better state management
mongoose.connection.on("connected", () => {
  if (!isDatabaseConnected) {
    isDatabaseConnected = true
    logger.info('Mongoose connected to MongoDB')
  }
})

mongoose.connection.on("error", (err) => {
  logger.error('Mongoose connection error', { error: err.message })
  // Don't change connection state on error - let reconnection logic handle it
})

mongoose.connection.on("disconnected", () => {
  if (isDatabaseConnected) {
    isDatabaseConnected = false
    changeStreamsActive = false
    logger.warn('Mongoose disconnected from MongoDB')
    
    // Only attempt reconnection if not already connecting
    if (!isConnecting) {
      setTimeout(() => {
        if (!isDatabaseConnected && !isConnecting) {
          connectWithRetry()
        }
      }, 10000) // Longer delay before reconnection
    }
  }
})

mongoose.connection.on("reconnected", () => {
  if (!isDatabaseConnected) {
    isDatabaseConnected = true
    logger.info('Mongoose reconnected to MongoDB')
    
    // Restart change streams after reconnection
    setTimeout(() => {
      if (isDatabaseConnected && !changeStreamsActive) {
        setupChangeStreams()
      }
    }, 5000)
  }
})

// Start initial connection
connectWithRetry()

// Optimized middleware stack
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
)

app.use(compression({ level: 6, threshold: 1024 }))

app.use(
  express.json({
    limit: "5mb",
    verify: (req, res, buf) => {
      try {
        JSON.parse(buf)
      } catch (e) {
        logger.warn('Invalid JSON payload received', { ip: req.ip })
        const parseError = new Error("Invalid JSON payload")
        parseError.status = 400
        throw parseError
      }
    },
  }),
)

app.use(cookieParser())

const SLOW_HTTP_REQUEST_THRESHOLD_MS = 5000
const SLOW_HTTP_REQUEST_LOG_COOLDOWN_MS = 5 * 60 * 1000
const slowHttpRequestLogTimes = new Map()

// Log failed requests in the error middleware and summarize only severe latency here.
app.use(
  morgan(
    (tokens, req, res) => {
      const requestId = req.headers["x-request-id"] || `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
      req.requestId = requestId
      
      const logData = {
        method: tokens.method(req, res),
        url: req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path,
        status: tokens.status(req, res),
        contentLength: tokens.res(req, res, 'content-length'),
        responseTime: tokens['response-time'](req, res),
        ip: req.ip,
        requestId
      }
      const status = Number(logData.status)
      const responseTime = Number(logData.responseTime)
      if (status >= 400 || responseTime < SLOW_HTTP_REQUEST_THRESHOLD_MS) return undefined

      const routeKey = `${logData.method}:${logData.url}`
      const lastLoggedAt = slowHttpRequestLogTimes.get(routeKey) || 0
      if (Date.now() - lastLoggedAt < SLOW_HTTP_REQUEST_LOG_COOLDOWN_MS) return undefined
      slowHttpRequestLogTimes.set(routeKey, Date.now())

      logger.warn("Slow HTTP request", logData)
      return undefined
    },
    {
      skip: (req, res) => process.env.NODE_ENV === "test" || req.url === "/health",
    },
  ),
)

// Query optimization middleware
app.use(
  queryOptimizationMiddleware({
    enableProfiling: process.env.NODE_ENV === "development",
    slowQueryThreshold: SLOW_HTTP_REQUEST_THRESHOLD_MS,
    logSlowQueries: false,
  }),
)
app.use(addQueryHints)
app.use(
  queryCacheMiddleware({
    ttl: 300,
    enabled: process.env.NODE_ENV === "production",
  }),
)

// Request ID and timing middleware
app.use((req, res, next) => {
  if (!req.requestId) {
    req.requestId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  }
  res.setHeader("x-request-id", req.requestId)
  req.startTime = Date.now()
  next()
})

// Enhanced health check endpoint
app.get("/health", async (req, res) => {
  try {
    const dbState = mongoose.connection.readyState
    const dbStatus = {
      0: "disconnected",
      1: "connected", 
      2: "connecting",
      3: "disconnecting",
    }[dbState]

    let dbStats = null
    let wsStats = null
    let schedulerStatus = null

    if (dbState === 1 && isDatabaseConnected) {
      try {
        await mongoose.connection.db.admin().ping()
        dbStats = await mongoose.connection.db.stats()
        wsStats = {
          totalConnections: wss ? wss.clients.size : 0,
          authenticatedConnections: authenticatedClients.size,
        }
        if (schedulerFunctions && typeof schedulerFunctions.getSchedulerStatus === 'function') {
          schedulerStatus = schedulerFunctions.getSchedulerStatus()
        }
      } catch (err) {
        logger.warn('Could not get health stats', { error: err.message })
      }
    }

    const healthInfo = {
      status: dbState === 1 && isDatabaseConnected ? "OK" : "DEGRADED",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      database: {
        status: dbStatus,
        connected: isDatabaseConnected,
        connectionAttempts,
        optimizationCompleted,
        ...(dbStats && {
          collections: dbStats.collections,
          dataSize: dbStats.dataSize,
          indexSize: dbStats.indexSize,
        }),
      },
      websocket: wsStats,
      scheduler: schedulerStatus || { isRunning: isSchedulerInitialized, available: !!schedulerFunctions },
      changeStreams: { active: changeStreamsActive },
      environment: process.env.NODE_ENV || "development",
      version: process.env.npm_package_version || "2.0.0",
    }

    res.status(200).json(healthInfo) // Always return 200 for health checks
  } catch (error) {
    logger.error('Health check failed', { error: error.message })
    res.status(503).json({
      status: "ERROR",
      timestamp: new Date().toISOString(),
      message: "Health information is temporarily unavailable.",
    })
  }
})

// API responses are user-specific and should always reach clients as fresh JSON.
// Ignore validators left by browser caches to prevent empty 304 responses in API clients.
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store")
  if (req.method === "GET") {
    delete req.headers["if-none-match"]
    delete req.headers["if-modified-since"]
  }
  next()
})

// Keep API handlers from querying MongoDB while the initial connection is pending.
// The HTTP server stays available for health checks during database startup.
app.use("/api", (req, res, next) => {
  if (isDatabaseConnected && mongoose.connection.readyState === 1) return next()

  res.setHeader("Retry-After", "2")
  return res.status(503).json({
    success: false,
    message: "The service is starting up. Please try again shortly.",
    code: "DATABASE_NOT_READY",
    requestId: req.requestId,
  })
})

// API routes
app.use("/api/users", userRoutes)
app.use("/api/ingest", nativeIngestionRoutes)
app.use("/api/devices", deviceRoutes)
app.use("/api/tank-types", tankTypeRoutes)
app.use("/api/sensor", sensorRoutes)
app.use("/api/blog", blogRoutes)
app.use("/api/volume-history", volumeHistoryRoutes)
app.use("/api/alerts", alertRoutes)
app.use('/api/thresholds', alertThresholdRoutes)
app.use("/api/proxy", proxyRoutes)

// Scheduler management endpoints
app.get("/api/scheduler/status", userAuthMiddleware, authorizeRoles("admin"), (req, res) => {
  try {
    const status = schedulerFunctions && typeof schedulerFunctions.getSchedulerStatus === 'function' 
      ? schedulerFunctions.getSchedulerStatus() 
      : { isRunning: false, error: 'Scheduler not available' }
    
    res.json({
      success: true,
      scheduler: {
        ...status,
        initialized: isSchedulerInitialized,
        available: !!schedulerFunctions
      }
    })
  } catch (error) {
    logger.error('Scheduler status check failed', { error: error.message })
    res.status(503).json({ success: false, message: "Service health information is temporarily unavailable." })
  }
})

app.post("/api/scheduler/start", userAuthMiddleware, authorizeRoles("admin"), async (req, res) => {
  try {
    if (!schedulerFunctions || typeof schedulerFunctions.startIngestionScheduler !== 'function') {
      return res.status(400).json({ success: false, error: 'Scheduler not available' })
    }
    
    if (isSchedulerInitialized) {
      return res.status(400).json({ success: false, error: 'Scheduler already running' })
    }
    
    schedulerFunctions.startIngestionScheduler()
    isSchedulerInitialized = true
    
    logger.info('Scheduler started via API')
    res.json({ success: true, message: 'Scheduler started successfully' })
  } catch (error) {
    logger.error('Failed to start scheduler via API', { error: error.message })
    res.status(500).json({ success: false, message: "We couldn’t start the data service. Please try again shortly." })
  }
})

app.post("/api/scheduler/stop", userAuthMiddleware, authorizeRoles("admin"), async (req, res) => {
  try {
    if (!schedulerFunctions || typeof schedulerFunctions.stopIngestionScheduler !== 'function') {
      return res.status(400).json({ success: false, error: 'Scheduler not available' })
    }
    
    schedulerFunctions.stopIngestionScheduler()
    isSchedulerInitialized = false
    
    logger.info('Scheduler stopped via API')
    res.json({ success: true, message: 'Scheduler stopped successfully' })
  } catch (error) {
    logger.error('Failed to stop scheduler via API', { error: error.message })
    res.status(500).json({ success: false, message: "We couldn’t stop the data service. Please try again shortly." })
  }
})

// Manual data processing endpoints
app.post("/api/scheduler/process-data", userAuthMiddleware, authorizeRoles("admin"), async (req, res) => {
  try {
    if (!schedulerFunctions || typeof schedulerFunctions.processRawSensorData !== 'function') {
      return res.status(400).json({ success: false, error: 'Data processing not available' })
    }
    
    await schedulerFunctions.processRawSensorData()
    logger.info('Manual data processing completed')
    res.json({ success: true, message: 'Data processing completed' })
  } catch (error) {
    logger.error('Manual data processing failed', { error: error.message })
    res.status(500).json({ success: false, message: "Data processing couldn’t be completed. Please try again shortly." })
  }
})

app.post("/api/scheduler/cleanup", userAuthMiddleware, authorizeRoles("admin"), async (req, res) => {
  try {
    if (!schedulerFunctions || typeof schedulerFunctions.cleanupOldData !== 'function') {
      return res.status(400).json({ success: false, error: 'Data cleanup not available' })
    }
    
    await schedulerFunctions.cleanupOldData()
    logger.info('Manual data cleanup completed')
    res.json({ success: true, message: 'Data cleanup completed' })
  } catch (error) {
    logger.error('Manual data cleanup failed', { error: error.message })
    res.status(500).json({ success: false, message: "Data cleanup couldn’t be completed. Please try again shortly." })
  }
})

app.post("/api/scheduler/generate-summary", userAuthMiddleware, authorizeRoles("admin"), async (req, res) => {
  try {
    if (!schedulerFunctions || typeof schedulerFunctions.generateDailySummary !== 'function') {
      return res.status(400).json({ success: false, error: 'Summary generation not available' })
    }
    
    await schedulerFunctions.generateDailySummary()
    logger.info('Manual summary generation completed')
    res.json({ success: true, message: 'Daily summary generated' })
  } catch (error) {
    logger.error('Manual summary generation failed', { error: error.message })
    res.status(500).json({ success: false, message: "The summary couldn’t be generated. Please try again shortly." })
  }
})


// Root endpoint with enhanced information
app.get("/", (req, res) => {
  res.status(200).json({
    message: "Welcome to the Enhanced bonaa API!",
    status: "running",
    version: "2.1.0",
    features: [
      "Real-time sensor data streaming",
      "Tank volume calculations and monitoring", 
      "Advanced analytics and reporting",
      "WebSocket authentication",
      "Automated data processing scheduler",
      "Professional sensor support",
      "Enhanced error handling and recovery"
    ],
    services: {
      database: isDatabaseConnected ? "connected" : "disconnected",
      scheduler: isSchedulerInitialized ? "running" : "stopped",
      changeStreams: changeStreamsActive ? "active" : "inactive",
      websocket: "active"
    },
    docs: "/api",
    health: "/health",
  })
})

// Enhanced API documentation endpoint
app.get("/api", (req, res) => {
  res.json({
    name: "Enhanced IoT Backend API with Tank Management",
    version: "2.1.0",
    description: "Real-time IoT Backend with WebSocket support, Tank Volume Monitoring, and Analytics",
    features: [
      "Real-time sensor data streaming",
      "Tank volume calculations and monitoring",
      "Advanced analytics and reporting", 
      "WebSocket authentication",
      "Automated data ingestion and processing",
      "Rate limiting (disabled in development)",
      "Query optimization",
      "Enhanced security and error handling",
      "Professional sensor support",
      "Alerts management",
      "Scheduler management"
    ],
    endpoints: {
      // Core API endpoints
      health: "/health",
      users: "/api/users",
      devices: "/api/devices", 
      tankTypes: "/api/tank-types",
      sensorDataIngest: "/api/ingest/readings",
      rawFrameIngest: "/api/ingest/raw-hex",
      sensorHistory: "/api/sensor/history",
      tankVolumeHistory: "/api/sensor/tank-volume-history/:tankId",
      volumeHistory: "/api/volume-history",
      alerts: "/api/alerts",
      analytics: "/api/sensor/analytic-data",
      latestAnalytics: "/api/sensor/latest-analytics",
      
      // Scheduler management endpoints
      schedulerStatus: "/api/scheduler/status",
      startScheduler: "/api/scheduler/start",
      stopScheduler: "/api/scheduler/stop",
      processData: "/api/scheduler/process-data",
      cleanupData: "/api/scheduler/cleanup", 
      generateSummary: "/api/scheduler/generate-summary",
      
      // WebSocket and Proxy
      websocket: `ws://localhost:${process.env.PORT || 5000}`,
      proxy: "/api/proxy",
    },
    websocket: {
      authentication: "Bearer token required",
      events: ["sensor-data", "tank-volume-update", "device-status", "system-alert"],
    },
  })
})

app.use(errorHandler)

// Keep unknown routes useful to visitors without echoing internal paths/methods.
app.use("*", (req, res) => {
  logger.warn('Route not found', {
    method: req.method,
    url: req.path,
    ip: req.ip,
    requestId: req.requestId
  })
  
  res.status(404).json({
    success: false,
    message: "We couldn’t find that page or action. Check the address and try again.",
    error: "We couldn’t find that page or action. Check the address and try again.",
    timestamp: new Date().toISOString(),
    requestId: req.requestId,
  })
})

const PORT = process.env.PORT || 5000
const server = app.listen(PORT, () => {
  logger.info('Server started', {
    port: PORT,
    mode: process.env.NODE_ENV || 'development',
    pid: process.pid
  })
  
  isServerReady = true
  
})

// Optimized WebSocket server with better connection management
const wss = new WebSocket.Server({
  server,
  perMessageDeflate: false,
  maxPayload: 1024 * 1024,
  verifyClient: (info) => {
    if (info.origin && !allowedClientOrigins.includes(info.origin)) return false
    if (wss.clients.size >= 100) {
      console.warn("🚫 WebSocket connection limit reached")
      return false
    }
    return true
  },
})

const authenticatedClients = new Map()
const websocketIdleMonitor = setInterval(async () => {
  if (authenticatedClients.size === 0 || !isDatabaseConnected) return
  try {
    const clients = [...authenticatedClients.entries()]
    const userIds = [...new Set(clients.map(([, client]) => client.userId))]
    const users = await User.find({ _id: { $in: userIds } }).select("+lastActivityAt").lean().maxTimeMS(5000)
    const activityByUserId = new Map(users.map((user) => [user._id.toString(), user.lastActivityAt]))
    const idleTimeoutMs = Math.max(1, Number.parseInt(process.env.SESSION_IDLE_TIMEOUT_MINUTES, 10) || 30) * 60 * 1000

    for (const [ws, client] of clients) {
      const lastActivityAt = activityByUserId.get(client.userId) || client.authenticatedAt
      if (Date.now() - new Date(lastActivityAt).getTime() >= idleTimeoutMs) {
        authenticatedClients.delete(ws)
        ws.close(4001, "Session expired after inactivity")
      }
    }
  } catch (error) {
    logger.warn("WebSocket idle session check failed", { error: error.message })
  }
}, 60 * 1000)
websocketIdleMonitor.unref()

// WebSocket authentication with timeout
const authenticateWebSocketClient = async (token) => {
  try {
    if (!token) return null
    const jwtSecret = process.env.TOKEN_KEY
    if (!jwtSecret) {
      throw new Error('JWT secret not configured')
    }

    const decoded = jwt.verify(token, jwtSecret, {
      algorithms: ["HS256"],
      issuer: process.env.JWT_ISSUER || "iot-backend",
      audience: process.env.JWT_AUDIENCE || "iot-users",
    })
    const user = await User.findById(decoded.id).select("+tokenVersion +lockUntil").lean().maxTimeMS(5000)

    return user && user.isActive && decoded.tokenVersion === (user.tokenVersion || 0) && (!user.lockUntil || user.lockUntil <= new Date()) ? user : null
  } catch (error) {
    logger.warn('WebSocket authentication failed', { error: error.message })
    return null
  }
}

wss.on("connection", (ws, req) => {
  const clientId = Math.random().toString(36).substring(7)
  const clientIP = req.socket.remoteAddress

  logger.debug('New WebSocket connection', { clientId, clientIP })

  ws.on("message", async (message) => {
    try {
      const data = JSON.parse(message.toString())

      if (data.type === "auth") {
        if (!data.token) {
          ws.send(JSON.stringify({
            type: "auth-error",
            message: "No token provided",
          }))
          return
        }

        try {
          const jwtSecret = process.env.TOKEN_KEY
          if (!jwtSecret) {
            ws.send(JSON.stringify({
              type: "auth-error",
              message: "Server configuration error",
            }))
            return
          }

          const cookieToken = (req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith("bonaa_session="))?.slice("bonaa_session=".length)
          const wsToken = data.token === "cookie-session" ? cookieToken : (cookieToken || data.token)
          const decoded = jwt.verify(wsToken, jwtSecret, {
            algorithms: ["HS256"],
            issuer: process.env.JWT_ISSUER || "iot-backend",
            audience: process.env.JWT_AUDIENCE || "iot-users",
          })
          const user = await User.findById(decoded.id).select("+tokenVersion +lastActivityAt")
          if (!user || !user.isActive || decoded.tokenVersion !== (user.tokenVersion || 0)) {
            ws.send(JSON.stringify({
              type: "auth-error",
              message: "User not found",
            }))
            return
          }

          const idleTimeoutMs = Math.max(1, Number.parseInt(process.env.SESSION_IDLE_TIMEOUT_MINUTES, 10) || 30) * 60 * 1000
          const lastActivityAt = user.lastActivityAt || new Date((decoded.iat || 0) * 1000)
          if (Date.now() - new Date(lastActivityAt).getTime() >= idleTimeoutMs) {
            await User.findOneAndUpdate(
              { _id: user._id, tokenVersion: user.tokenVersion || 0 },
              { $inc: { tokenVersion: 1 } },
            )
            ws.send(JSON.stringify({ type: "auth-error", message: "Session expired after inactivity" }))
            ws.close(4001, "Session expired after inactivity")
            return
          }

          authenticatedClients.set(ws, {
            userId: user._id.toString(),
            username: user.username,
            role: user.role,
            clientId,
            authenticatedAt: new Date(),
          })

          ws.send(JSON.stringify({
            type: "auth-success",
            message: "Authentication successful",
            user: {
              id: user._id,
              username: user.username,
              role: user.role,
            },
          }))
        } catch (tokenError) {
          ws.send(JSON.stringify({
            type: "auth-error",
            message: "Invalid token",
          }))
        }
      } else if (data.type === "get_data") {
        const clientInfo = authenticatedClients.get(ws)
        if (!clientInfo) {
          ws.send(JSON.stringify({
            type: "error",
            message: "Not authenticated",
            requestId: data.requestId,
          }))
          return
        }

        try {
          let responseData = null

          // Handle different data types with database availability checks
          if (!isDatabaseConnected && data.dataType !== "system_health") {
            ws.send(JSON.stringify({
              type: "data_error",
              dataType: data.dataType,
              error: "Database not available",
              message: "Database not available",
              requestId: data.requestId,
            }))
            return
          }

          switch (data.dataType) {
            case "dashboard_stats":
              const totalUsers = await User.countDocuments()
              const totalDevices = await Device.countDocuments()
              const activeDevices = await Device.countDocuments({ status: "online" })
              const totalAlerts = await Alert.countDocuments()
              responseData = {
                totalUsers,
                totalDevices,
                activeDevices,
                totalAlerts,
                systemHealth: isDatabaseConnected && isServerReady ? "good" : "degraded",
                schedulerStatus: isSchedulerInitialized ? "running" : "stopped"
              }
              break

            case "system_health":
              responseData = {
                status: isDatabaseConnected && isServerReady ? "healthy" : "degraded",
                database: isDatabaseConnected ? "connected" : "disconnected",
                websocket: "active",
                scheduler: isSchedulerInitialized ? "running" : "stopped",
                changeStreams: changeStreamsActive ? "active" : "inactive",
                lastCheck: new Date(),
              }
              break

            case "system_stats":
              responseData = await getSystemStatsSnapshot()
              break

            case "scheduler_status":
              const schedulerStatus = schedulerFunctions && typeof schedulerFunctions.getSchedulerStatus === 'function' 
                ? schedulerFunctions.getSchedulerStatus() 
                : { isRunning: false, error: 'Scheduler not available' }
              
              responseData = {
                ...schedulerStatus,
                initialized: isSchedulerInitialized,
                available: !!schedulerFunctions
              }
              break

            // Add other cases as needed...
            default:
              ws.send(JSON.stringify({
                type: "data_error",
                dataType: data.dataType,
                error: `Unknown data type: ${data.dataType}`,
                message: `Unknown data type: ${data.dataType}`,
                requestId: data.requestId,
              }))
              return
          }

          ws.send(JSON.stringify({
            type: "data_response",
            dataType: data.dataType,
            data: responseData,
            requestId: data.requestId,
            timestamp: new Date().toISOString(),
          }))
        } catch (dataError) {
          logger.error('WebSocket data fetch error', { clientId, error: dataError.message })
          ws.send(JSON.stringify({
            type: "data_error",
            dataType: data.dataType,
            error: dataError.message,
            message: `Failed to fetch ${data.dataType}: ${dataError.message}`,
            requestId: data.requestId,
          }))
        }
      } else if (data.type === "ping") {
        ws.send(JSON.stringify({
          type: "pong",
          timestamp: new Date(),
        }))
      }
    } catch (parseError) {
      logger.warn('WebSocket message parse error', { clientId, error: parseError.message })
      ws.send(JSON.stringify({
        type: "error",
        message: "Invalid message format",
      }))
    }
  })

  // Set authentication timeout
  const authTimeout = setTimeout(() => {
    if (!authenticatedClients.has(ws)) {
      ws.send(JSON.stringify({
        type: "auth-timeout",
        message: "Authentication timeout",
      }))
      ws.close(1008, "Authentication timeout")
    }
  }, 30000)

  // Send welcome message
  ws.send(JSON.stringify({
    type: "welcome",
    message: "Connected to Enhanced IoT WebSocket server",
    clientId,
    serverReady: isServerReady,
    databaseReady: isDatabaseConnected,
    timestamp: new Date().toISOString(),
  }))

  ws.on("close", (code, reason) => {
    clearTimeout(authTimeout)
    const clientInfo = authenticatedClients.get(ws)
    if (clientInfo) {
      logger.debug('WebSocket client disconnected', { clientId, userId: clientInfo.userId })
      authenticatedClients.delete(ws)
    }
  })

  ws.on("error", (error) => {
    logger.error('WebSocket error', { clientId, error: error.message })
    clearTimeout(authTimeout)
    authenticatedClients.delete(ws)
  })
})

// Enhanced change streams with better error handling
const setupChangeStreams = () => {
  if (changeStreamsActive) {
    return
  }

  if (!isDatabaseConnected || mongoose.connection.readyState !== 1) {
    setTimeout(setupChangeStreams, 10000)
    return
  }

  try {
    const sensorDataChangeStream = SensorData.watch([{ $match: { operationType: "insert" } }], { 
      fullDocument: "updateLookup", 
      maxAwaitTimeMS: 10000
    })
    
    sensorDataChangeStream.on("change", async (change) => {
      try {
        const newSensorData = change.fullDocument
        if (!newSensorData) return
        
        const device = await Device.findById(newSensorData.deviceId)
          .populate("tankType")
          .populate("assignedToUser")
          .lean()
          .maxTimeMS(8000)
          
        if (!device) return

        // Historical backfill rows are stored for charts, but they must not be
        // replayed to live clients or treated as newly arrived device readings.
        if (newSensorData.source !== "native_device" && device.lastSeen && new Date(newSensorData.timestamp) < new Date(device.lastSeen)) return
        
        const enrichedData = {
          ...newSensorData,
          device: {
            _id: device._id,
            name: device.name,
            serialNumber: device.serialNumber,
            type: device.type,
            assignedToUser: device.assignedToUser,
          },
        }
        
        broadcastSensorData(enrichedData)
        
        // Process tank volume if applicable
        let rawLevelReading = null
        if (newSensorData.ultrasonic_liquid_level !== undefined && newSensorData.ultrasonic_liquid_level !== null) {
          rawLevelReading = newSensorData.ultrasonic_liquid_level
        } else if (newSensorData.pressure_level !== undefined && newSensorData.pressure_level !== null) {
          rawLevelReading = newSensorData.pressure_level
        } else if (newSensorData.liquid_level_raw !== undefined && newSensorData.liquid_level_raw !== null) {
          rawLevelReading = newSensorData.liquid_level_raw
        }

        if (rawLevelReading !== null && device.isTankCompatible && device.tankType) {
          try {
            const volumeResult = await processTankVolumeReading(device.tankType, rawLevelReading, newSensorData, device)
            if (volumeResult && volumeResult.success) {
              broadcastTankVolumeUpdate(volumeResult)
            }
          } catch (volumeError) {
            logger.warn("Tank volume could not be updated from sensor reading", { error: volumeError.message })
          }
        }
      } catch (error) {
        logger.error('Error processing change event', { error: error.message })
      }
    })

    sensorDataChangeStream.on("error", (error) => {
      changeStreamsActive = false
      logger.error('Change stream error', { error: error.message })
      
      // Retry setup after delay
      setTimeout(() => {
        if (isDatabaseConnected) {
          setupChangeStreams()
        }
      }, 30000)
    })
    
    sensorDataChangeStream.on("close", () => {
      changeStreamsActive = false
      logger.warn('MongoDB change stream closed')
      
      // Retry setup if database is still connected
      setTimeout(() => {
        if (isDatabaseConnected) {
          setupChangeStreams()
        }
      }, 20000)
    })
    
    changeStreamsActive = true
  } catch (error) {
    changeStreamsActive = false
    logger.error('Failed to set up Change Streams', { error: error.message })
    setTimeout(setupChangeStreams, 30000)
  }
}

// Function to broadcast sensor data to authenticated clients
const broadcastSensorData = (data) => {
  const message = JSON.stringify({
    type: "sensor-data",
    data,
    timestamp: new Date().toISOString(),
  })
  
  authenticatedClients.forEach((clientInfo, ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      if (clientInfo.role === "admin" || (data.device && data.device.assignedToUser && clientInfo.userId === data.device.assignedToUser._id.toString())) {
        try {
          ws.send(message)
        } catch (wsError) {
          console.error(`❌ [WebSocket] Broadcast error: ${wsError.message}`)
          authenticatedClients.delete(ws)
        }
      }
    }
  })
}

// Function to broadcast tank volume updates
const broadcastTankVolumeUpdate = (data) => {
  const message = JSON.stringify({
    type: "tank-volume-update",
    data,
    timestamp: new Date().toISOString(),
  })
  
  authenticatedClients.forEach((clientInfo, ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      if (clientInfo.role === "admin" || (data.assignedToUser && clientInfo.userId === data.assignedToUser.toString())) {
        try {
          ws.send(message)
        } catch (wsError) {
          console.error(`❌ [WebSocket] Broadcast error: ${wsError.message}`)
          authenticatedClients.delete(ws)
        }
      }
    }
  })
}

const broadcastSystemAlert = (alert) => {
  const message = JSON.stringify({
    type: "system-alert",
    data: alert,
    timestamp: new Date().toISOString(),
  })
  
  authenticatedClients.forEach((clientInfo, ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      const isRelatedToUser = alert.relatedEntities.some((entity) => entity.entityType === "user" && entity.entityId.toString() === clientInfo.userId)
      if (clientInfo.role === "admin" || isRelatedToUser) {
        try {
          ws.send(message)
        } catch (wsError) {
          console.error(`❌ [WebSocket] Broadcast error: ${wsError.message}`)
          authenticatedClients.delete(ws)
        }
      }
    }
  })
}

// Enhanced graceful shutdown
const gracefulShutdown = async (signal) => {
  logger.info('Graceful shutdown initiated', { signal })
  console.log(`\n📢 Received ${signal}. Shutting down gracefully...`.yellow)

  let shutdownTimer = setTimeout(() => {
    logger.error('Shutdown timeout reached, forcing exit')
    console.error("⚠️ Shutdown timeout, forcing exit".red)
    process.exit(1)
  }, 30000)

  try {
    // Stop scheduler first
    if (schedulerFunctions && typeof schedulerFunctions.stopIngestionScheduler === 'function') {
      try {
        schedulerFunctions.stopIngestionScheduler()
        isSchedulerInitialized = false
        console.log("🔧 [Scheduler] Stopped".cyan)
      } catch (schedError) {
        console.error("❌ [Scheduler] Stop error:", schedError.message)
      }
    }

    // Close HTTP server
    server.close(() => {
      logger.info('HTTP server closed')
      console.log("🛑 [Server] HTTP server closed".yellow)
    })

    // Close WebSocket connections
    wss.clients.forEach((ws) => {
      try {
        ws.close(1000, "Server shutting down")
      } catch (error) {
        console.error("❌ [WebSocket] Close error:", error.message)
      }
    })

    wss.close(() => {
      logger.info('WebSocket server closed')
      console.log("🔌 [WebSocket] Server closed".cyan)
    })

    // Close database connection
    try {
      changeStreamsActive = false
      await mongoose.connection.close()
      isDatabaseConnected = false
      logger.info('MongoDB connection closed')
      console.log("🗄️ [Database] Connection closed".cyan)
    } catch (err) {
      logger.error('Error closing MongoDB connection', { error: err.message })
      console.error("❌ [Database] Close error:", err.message)
    }

    clearTimeout(shutdownTimer)
    logger.info('Graceful shutdown completed')
    console.log("💤 Graceful shutdown completed".green)
    process.exit(0)

  } catch (error) {
    logger.error('Error during graceful shutdown', { error: error.message })
    console.error("❌ Shutdown error:", error.message)
    clearTimeout(shutdownTimer)
    process.exit(1)
  }
}

// Enhanced process event handlers
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"))
process.on("SIGINT", () => gracefulShutdown("SIGINT"))

process.on("unhandledRejection", (err, promise) => {
  logger.error('Unhandled Rejection', {
    error: err.message,
    stack: err.stack
  })

  console.error(`❌ Unhandled Rejection: ${err.message}`.red)
  
  // Don't crash in production for network errors
  const isNetworkError = err.message.includes("ECONNREFUSED") || 
                        err.message.includes("querySrv") ||
                        err.message.includes("getaddrinfo") ||
                        err.message.includes("ENOTFOUND")

  if (isNetworkError && process.env.NODE_ENV === "production") {
    logger.warn('Network error detected, continuing operation')
    console.log("🔄 [Recovery] Network error detected, continuing...".yellow)
  } else if (process.env.NODE_ENV !== "production") {
    console.error("💥 Shutting down due to unhandled rejection".red)
    gracefulShutdown("UNHANDLED_REJECTION")
  }
})

process.on("uncaughtException", (err) => {
  logger.error('Uncaught Exception', {
    error: err.message,
    stack: err.stack
  })

  console.error(`❌ Uncaught Exception: ${err.message}`.bgRed.white.bold)

  const isRecoverableError = err.message.includes("ENOTFOUND") ||
                            err.message.includes("getaddrinfo") ||
                            err.message.includes("ECONNREFUSED") ||
                            err.message.includes("querySrv") ||
                            err.message.includes("startIngestionScheduler is not a function")

  if (isRecoverableError && process.env.NODE_ENV === "production") {
    logger.warn('Recoverable error detected, attempting recovery')
    console.log("🔄 [Recovery] Attempting recovery...".yellow)

    setTimeout(() => {
      if (!isDatabaseConnected && !isConnecting) {
        console.log("🔄 [Recovery] Attempting database reconnection".blue)
        connectWithRetry()
      }
    }, 15000)

    return
  }

  logger.error('Server will shut down due to uncaught exception')
  console.error("💥 Server shutting down due to uncaught exception".red)
  gracefulShutdown("UNCAUGHT_EXCEPTION")
})

// Export for testing purposes
module.exports = { 
  app, 
  server, 
  wss, 
  gracefulShutdown,
  isDatabaseConnected: () => isDatabaseConnected,
  isSchedulerInitialized: () => isSchedulerInitialized,
  changeStreamsActive: () => changeStreamsActive
}
