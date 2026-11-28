const colors = require("colors")

const getStatusCode = (err) => {
  if (err.name === "CastError") return 404
  if (err.code === 11000) return 409
  if (err.name === "ValidationError") return 400
  if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") return 401
  if (err.name === "MongoNetworkError" || err.name === "MongoTimeoutError") return 503
  if (err.status === 429) return 429
  return err.statusCode || err.status || 500
}

const isClearOperationalMessage = (err) => {
  if (!err.isOperational || typeof err.message !== "string" || err.message.length > 220) return false
  return !/\b(?:mongodb|mongoose|objectid|jwt|stack trace|database error|aggregation pipeline|econn\w*|upstream api|internal server)\b/i.test(err.message)
}

const getUserMessage = (err, statusCode, req) => {
  if (req.originalUrl.split("?")[0] === "/api/users/login" && statusCode === 401) {
    return "The email address or password isn’t correct. Check both and try again."
  }
  if (statusCode === 400 && isClearOperationalMessage(err)) return err.message
  if (statusCode === 401) return "Your sign-in has expired. Please sign in again."
  if (statusCode === 403) return "You don’t have permission to do that. Contact your administrator if you think you should."
  if (statusCode === 404) return "We couldn’t find the requested information. Refresh the page and try again."
  if (statusCode === 409) return "This item already exists or has changed. Refresh the page and try again."
  if (statusCode === 423) return "Sign-in is temporarily unavailable for this account. Please wait and try again."
  if (statusCode === 429) return "There have been too many attempts. Please wait a few minutes and try again."
  if (statusCode === 501) return "This action isn’t available yet. Please contact your administrator."
  if (statusCode === 502 || statusCode === 503 || statusCode === 504) {
    return "The service is temporarily unavailable. Please try again shortly."
  }
  if (statusCode >= 500) return "Something went wrong on our side. Please try again shortly."
  return "We couldn’t complete that request. Please check the information and try again."
}

/** Log diagnostic detail on the server, but return a safe, consistent message to clients. */
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err)

  const statusCode = getStatusCode(err)
  const requestInfo = {
    method: req.method,
    url: req.path,
    ip: req.ip,
    userAgent: req.get("User-Agent"),
    requestId: req.requestId,
    user: req.user?.username || "anonymous",
  }

  const logRequestError = statusCode >= 500 ? console.error : console.warn
  logRequestError(`[API] Request failed (${statusCode}): ${err.message}`, requestInfo)
  if (process.env.NODE_ENV === "development" && statusCode >= 500 && err.stack) {
    console.error(`📚 Stack: ${err.stack}`.red)
  }

  const message = getUserMessage(err, statusCode, req)
  const response = {
    success: false,
    message,
    // Keep the legacy property while returning the standard `message` field.
    error: message,
    timestamp: new Date().toISOString(),
    requestId: req.requestId,
  }
  if (typeof err.code === "string" && err.isOperational) response.code = err.code

  res.status(statusCode).json(response)
}

module.exports = errorHandler
