"use client"

import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react"
import { useCookies } from "react-cookie"
import { useNavigate, useLocation } from "react-router-dom"
import axiosInstance from "../lib/axiosInstance"
import { toast } from "react-hot-toast"
import { isProtectedRoute } from "../lib/utils"

const AuthContext = createContext(null)

export const AuthProvider = ({ children }) => {
  const [cookies, setCookie, removeCookie] = useCookies(["token"])
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [user, setUser] = useState(null)
  const [loadingAuth, setLoadingAuth] = useState(true)

  const isManuallyLoggingOut = useRef(false)
  const profileFetchTimeoutRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()

  const baseurl = process.env.REACT_APP_BASE_URL || "http://localhost:5001"

  useEffect(() => {
    // Request interceptor to add auth headers
    const requestInterceptor = axiosInstance.interceptors.request.use(
      (config) => {
        const token = cookies.token
        if (token) {
          config.headers.Authorization = `Bearer ${token}`
        }
        return config
      },
      (error) => {
        return Promise.reject(error)
      },
    )

    // Response interceptor for handling auth errors with throttling
    const responseInterceptor = axiosInstance.interceptors.response.use(
      (response) => response,
      (error) => {
        // Check if the error is an authentication error (401 or 403)
        if (error.response && (error.response.status === 401 || error.response.status === 403)) {

          // Only trigger logout logic if not already in a manual logout process
          if (!isManuallyLoggingOut.current) {
            removeCookie("token", { path: "/" })
            setIsAuthenticated(false)
            setUser(null)
            localStorage.removeItem("lastAuthToast")
            navigate("/login")

            // Throttled error message
            const lastToastTime = localStorage.getItem("lastAuthToast")
            const now = Date.now()
            if (!lastToastTime || now - Number.parseInt(lastToastTime) > 10000) {
              toast.error(error.response.data?.message || "Session expired. Please log in again.")
              localStorage.setItem("lastAuthToast", now.toString())
            }
          }
        }
        return Promise.reject(error)
      },
    )

    // Clean up the interceptors on unmount
    return () => {
      axiosInstance.interceptors.request.eject(requestInterceptor)
      axiosInstance.interceptors.response.eject(responseInterceptor)
    }
  }, [cookies.token, removeCookie, navigate])

  const fetchUserProfile = useCallback(
    async (token) => {
      const now = Date.now()

      if (!token) {
        setUser(null)
        setIsAuthenticated(false)
        setLoadingAuth(false)
        if (!isManuallyLoggingOut.current && isProtectedRoute(location.pathname)) {
          navigate("/login")
        }
        return null
      }

      try {
        const response = await axiosInstance.get(`${baseurl}/api/users/profile`, {
          timeout: 30000, // Increased to 30 seconds due to slow backend
        })

        const userData = response.data.data || response.data.user || response.data

        setUser(userData)
        setIsAuthenticated(true)
        isManuallyLoggingOut.current = false // Reset on successful authentication
        return userData
      } catch (err) {
        if (err.code === "ECONNABORTED") {
          const lastToastTime = localStorage.getItem("lastAuthToast")
          const now = Date.now()
          if (!lastToastTime || now - Number.parseInt(lastToastTime) > 10000) {
            toast.error("Connection timeout. Retrying...")
            localStorage.setItem("lastAuthToast", now.toString())
          }

          setTimeout(() => {
            if (token && !isManuallyLoggingOut.current) {
              fetchUserProfile(token)
            }
          }, 5000)

          return user // Return existing user data
        } else if (
          !isManuallyLoggingOut.current &&
          (!err.response || (err.response.status !== 401 && err.response.status !== 403))
        ) {
          const lastToastTime = localStorage.getItem("lastAuthToast")
          const now = Date.now()
          if (!lastToastTime || now - Number.parseInt(lastToastTime) > 10000) {
            toast.error(err.response?.data?.message || "Failed to load profile. Please try again.")
            localStorage.setItem("lastAuthToast", now.toString())
          }
        }

        if (err.response && (err.response.status === 401 || err.response.status === 403)) {
          setUser(null)
          setIsAuthenticated(false)
        }

        return null
      } finally {
        setLoadingAuth(false)
      }
    },
    [baseurl, navigate, location.pathname],
  )

  useEffect(() => {
    // Clear any existing timeout
    if (profileFetchTimeoutRef.current) {
      clearTimeout(profileFetchTimeoutRef.current)
    }

    if (cookies.token) {
      isManuallyLoggingOut.current = false // Reset if a token is present

      profileFetchTimeoutRef.current = setTimeout(() => {
        fetchUserProfile(cookies.token)
      }, 200) // Reduced from 500ms to 200ms
    } else {
      setUser(null)
      setIsAuthenticated(false)
      setLoadingAuth(false)

      // Only navigate to login if accessing a protected route and not explicitly logging out manually.
      if (!isManuallyLoggingOut.current && isProtectedRoute(location.pathname)) {
        navigate("/login")
      }
    }

    return () => {
      if (profileFetchTimeoutRef.current) {
        clearTimeout(profileFetchTimeoutRef.current)
      }
    }
  }, [cookies.token, fetchUserProfile, navigate, location.pathname])

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (profileFetchTimeoutRef.current) {
        clearTimeout(profileFetchTimeoutRef.current)
      }
    }
  }, [])

  const login = (token, rememberMe = false, userData = null) => {
    if (!token) throw new Error("A session token is required to sign in.")
    // Set cookie with appropriate expiration
    const cookieOptions = {
      path: "/",
      maxAge: rememberMe ? 3600 * 24 * 30 : 3600 * 24, // 30 days if remember me, otherwise 1 day
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    }

    setCookie("token", token, cookieOptions)
    setIsAuthenticated(true)
    setUser(userData)
    setLoadingAuth(false)
    isManuallyLoggingOut.current = false
  }

  const logout = () => {
    isManuallyLoggingOut.current = true
    removeCookie("token", { path: "/" })
    setIsAuthenticated(false)
    setUser(null)
    localStorage.removeItem("lastAuthToast")

    // Clear any pending profile fetch
    if (profileFetchTimeoutRef.current) {
      clearTimeout(profileFetchTimeoutRef.current)
    }

    navigate("/")
  }

  if (loadingAuth) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-900 text-white">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-lg mb-2">Authenticating...</p>
          <p className="text-sm text-gray-400">This may take a moment due to server load</p>
          <button
            onClick={() => {
              setLoadingAuth(false)
              if (cookies.token) {
                fetchUserProfile(cookies.token)
              }
            }}
            className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded text-sm transition-colors"
          >
            Retry Authentication
          </button>
        </div>
      </div>
    )
  }

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        user,
        login,
        logout,
        token: cookies.token,
        loadingAuth,
        axiosInstance,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}

// Export the axios instance for use in API utilities
export { axiosInstance }
