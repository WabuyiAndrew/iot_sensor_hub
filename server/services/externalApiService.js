
const axios = require("axios")
const { ErrorResponse } = require("../utils/errorResponse")

class ExternalApiService {
  constructor() {
    this.baseURL = (process.env.EXTERNAL_API_BASE_URL || "http://188.166.125.28/nkusu-iot/api/nkusu-iot").replace(/\/+$/, "")
    this.timeout = 30000 // 30 seconds timeout

    // Create axios instance with default config
    this.apiClient = axios.create({
      baseURL: this.baseURL,
      timeout: this.timeout,
      maxRedirects: 0,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    })

    // Successful polling is intentionally quiet; failures are summarized by the scheduler.
    this.apiClient.interceptors.response.use(
      (response) => response,
      (error) => {
        return Promise.reject(this.handleApiError(error))
      },
    )
  }

  handleApiError(error) {
    if (error.response) {
      // Server responded with error status
      const { status, data } = error.response
      const redirected = status >= 300 && status < 400
      const mappedError = new ErrorResponse(
        redirected
          ? "External API redirected the HTTP request; the configured HTTP endpoint must remain reachable without HTTPS redirection."
          : data?.message || `External API error: ${status}`,
        redirected ? 502 : status,
        redirected ? "EXTERNAL_API_REDIRECT" : data?.code || "EXTERNAL_API_ERROR",
        redirected ? { upstreamStatus: status } : data,
      )
      mappedError.retryable = status === 429 || status >= 500
      return mappedError
    } else if (error.request) {
      // Request was made but no response received
      const code = error.code || ""
      const tlsFailure = ["CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"].includes(code)
      const mappedError = new ErrorResponse(
        tlsFailure ? "External API TLS certificate validation failed." : "External API is not responding.",
        tlsFailure ? 502 : 503,
        tlsFailure ? "EXTERNAL_API_TLS_ERROR" : "SERVICE_UNAVAILABLE",
      )
      mappedError.causeCode = code || undefined
      mappedError.retryable = !tlsFailure && ["ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "EAI_AGAIN", "ENETUNREACH"].includes(code)
      return mappedError
    } else {
      // Something else happened
      const mappedError = new ErrorResponse("Failed to connect to external API", 500, "CONNECTION_ERROR")
      mappedError.retryable = false
      mappedError.causeCode = error.code || undefined
      return mappedError
    }
  }

  // Fetch device status from external API
  async getDeviceStatus(devices = []) {
    if (devices.length === 0) {
      throw new ErrorResponse("The 'devices' parameter is required for this API endpoint.", 400, "MISSING_PARAMETER")
    }

    const params = { devices: devices.join(",") }

    const response = await this.apiClient.get("/status", { params })

    return {
      success: true,
      data: response.data,
      timestamp: new Date().toISOString(),
    }
  }

  // Fetch analytics data from external API
  async getAnalyticsData(options = {}) {
    const { startDate, period = "MONTHLY", deviceType = "Level1", deviceNumber } = options

    const params = { period, deviceType }

    if (startDate) params.startDate = startDate
    if (deviceNumber) params.deviceNo = deviceNumber

    const response = await this.apiClient.get("/analytic-data", { params })

    return {
      success: true,
      data: response.data,
      timestamp: new Date().toISOString(),
    }
  }

  // Fetch raw sensor data from external API
  async getSensorData(options = {}) {
    const { page = 0, size = 10 } = options
    const params = { page, size }

    const response = await this.apiClient.get("/sensor-data", { params })

    return {
      success: true,
      data: response.data,
      pagination: {
        page,
        size,
        total: response.data?.totalElements || 0,
        totalPages: response.data?.totalPages,
        numberOfElements: response.data?.numberOfElements,
      },
      timestamp: new Date().toISOString(),
    }
  }

  // Generic method for custom API calls
  async makeRequest(endpoint, method = "GET", data = null, params = {}) {
    const normalizedMethod = method.toLowerCase()
    const config = {
      method: normalizedMethod,
      url: endpoint,
      params,
    }

    if (data && ["post", "put", "patch"].includes(normalizedMethod)) {
      config.data = data
    }

    const response = await this.apiClient(config)

    return {
      success: true,
      data: response.data,
      status: response.status,
      timestamp: new Date().toISOString(),
    }
  }
}

// Export singleton instance
module.exports = new ExternalApiService()
