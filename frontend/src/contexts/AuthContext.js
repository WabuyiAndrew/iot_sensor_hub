"use client"

import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react"
import { useCookies } from "react-cookie"
import { useNavigate, useLocation } from "react-router-dom"
import axiosInstance from "../lib/axiosInstance"
import { toast } from "react-hot-toast"
import { isProtectedRoute } from "../lib/utils"
import { API_ORIGIN } from "../config/api"
import SiteLoader from "../components/SiteLoader"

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
        const response = await axiosInstance.get(`${API_ORIGIN}/api/users/profile`, {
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
    [navigate, location.pathname],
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

  const login = (_token, rememberMe = false, userData = null) => {
    // Nonsecret marker for legacy UI checks; the JWT remains HttpOnly.
    const cookieOptions = {
      path: "/",
      maxAge: rememberMe ? 3600 * 24 * 30 : 3600 * 24, // 30 days if remember me, otherwise 1 day
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    }

    setCookie("token", "cookie-session", cookieOptions)
    setIsAuthenticated(true)
    setUser(userData)
    setLoadingAuth(false)
    isManuallyLoggingOut.current = false
  }

  const logout = async () => {
    isManuallyLoggingOut.current = true
    try { await axiosInstance.post("/api/users/logout") } catch (error) { console.warn("Server logout could not be confirmed") }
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
      <SiteLoader
        variant="fullscreen"
        message="Authenticating..."
        caption="This may take a moment while we prepare your workspace."
      >
        <button
            className="site-loader-retry"
            onClick={() => {
              setLoadingAuth(false)
              if (cookies.token) {
                fetchUserProfile(cookies.token)
              }
            }}
          >
            Retry Authentication
          </button>
      </SiteLoader>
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
