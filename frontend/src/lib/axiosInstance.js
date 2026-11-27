import axios from "axios"
import { API_ORIGIN } from "../config/api"
import { getUserFacingError } from "./userFacingErrors"

// Create an Axios instance for API calls with optimized settings
const axiosInstance = axios.create({
  withCredentials: true,
  timeout: 30000, // 30 second timeout due to slow backend
  maxRedirects: 3,
  baseURL: API_ORIGIN,
})

// Request interceptor to add auth headers
axiosInstance.interceptors.request.use(
  (config) => {
    // Get token from cookies or localStorage
    const token = document.cookie
      .split("; ")
      .find((row) => row.startsWith("token="))
      ?.split("=")[1]

    if (token) {
      config.headers.Authorization = `Bearer ${token}`
      console.log("[axiosInstance - Request Interceptor] Added Authorization header")
    }
    return config
  },
  (error) => {
    console.error("[axiosInstance - Request Interceptor] Error:", error)
    return Promise.reject(error)
  },
)

// Authentication state and navigation are handled once in AuthContext.
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    error.message = getUserFacingError(error)
    return Promise.reject(error)
  },
)

export default axiosInstance
