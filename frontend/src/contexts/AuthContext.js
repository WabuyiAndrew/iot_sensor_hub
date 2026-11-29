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
  const [sessionIdleTimeoutMinutes, setSessionIdleTimeoutMinutes] = useState(30)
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
        // A 403 means the user lacks permission; it does not mean the session expired.
        if (error.response?.status === 401) {

          // Only trigger logout logic if not already in a manual logout process
          if (!isManuallyLoggingOut.current) {
            removeCookie("token", { path: "/" })
            setIsAuthenticated(false)
            setUser(null)
            navigate("/login")

            // Several protected requests can fail together when a session expires.
            // Keep the throttle marker until a successful login instead of clearing
            // it for every 401, otherwise each response shows another toast.
            const lastToastTime = localStorage.getItem("lastAuthToast")
            const now = Date.now()
            if (!lastToastTime || now - Number.parseInt(lastToastTime) > 10000) {
              toast.error("Your sign-in has expired. Please sign in again.")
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

        // A profile request may finish after the user has already signed out.
        if (isManuallyLoggingOut.current) return null

        const userData = response.data.data || response.data.user || response.data

        setUser(userData)
        setSessionIdleTimeoutMinutes(Number(response.data.sessionIdleTimeoutMinutes) || 30)
        setIsAuthenticated(true)
        isManuallyLoggingOut.current = false // Reset on successful authentication
        return userData
      } catch (err) {
        if (err.code === "ECONNABORTED") {
          // Keep the current UI state and let the user retry or the next request recover.
          return user // Return existing user data
        }

        if (err.response?.status === 401) {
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

  const login = (_token, rememberMe = false, userData = null, sessionExpiresAt = null, idleTimeoutMinutes = 30) => {
    // Nonsecret marker for legacy UI checks; the JWT remains HttpOnly.
    const configuredRemainingMs = new Date(sessionExpiresAt || "").getTime() - Date.now()
    const cookieOptions = {
      path: "/",
      maxAge: Number.isFinite(configuredRemainingMs) && configuredRemainingMs > 0
        ? Math.floor(configuredRemainingMs / 1000)
        : rememberMe ? 12 * 60 * 60 : 4 * 60 * 60,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    }

    setCookie("token", "cookie-session", cookieOptions)
    setIsAuthenticated(true)
    setUser(userData)
    setSessionIdleTimeoutMinutes(Number(idleTimeoutMinutes) || 30)
    if (userData?._id || userData?.id) {
      localStorage.setItem(`lastUserActivity:${userData._id || userData.id}`, Date.now().toString())
    }
    setLoadingAuth(false)
    isManuallyLoggingOut.current = false
    localStorage.removeItem("lastAuthToast")
  }

  const logout = useCallback(async () => {
    isManuallyLoggingOut.current = true
    // Start server-side invalidation while the credential is still available,
    // but let the client sign out immediately. Logout failures are intentionally silent.
    axiosInstance.post("/api/users/logout").catch(() => {})
    removeCookie("token", { path: "/" })
    setIsAuthenticated(false)
    setUser(null)
    localStorage.removeItem("lastAuthToast")
    if (user?._id || user?.id) localStorage.removeItem(`lastUserActivity:${user._id || user.id}`)

    // Clear any pending profile fetch
    if (profileFetchTimeoutRef.current) {
      clearTimeout(profileFetchTimeoutRef.current)
    }

    navigate("/")
  }, [axiosInstance, removeCookie, navigate, user])

  useEffect(() => {
    if (!isAuthenticated || !user) return undefined

    const userId = user._id || user.id
    if (!userId) return undefined

    const activityKey = `lastUserActivity:${userId}`
    const idleTimeoutMs = sessionIdleTimeoutMinutes * 60 * 1000
    const activityPingIntervalMs = 5 * 60 * 1000
    let lastPingAt = 0
    let lastActivityWriteAt = 0
    let idleLogoutStarted = false

    const recordActivity = () => {
      const now = Date.now()
      if (now - lastActivityWriteAt >= 1000) {
        localStorage.setItem(activityKey, now.toString())
        lastActivityWriteAt = now
      }
      if (now - lastPingAt >= activityPingIntervalMs) {
        lastPingAt = now
        axiosInstance.post("/api/users/session/activity").catch(() => {})
      }
    }

    const checkIdle = () => {
      const lastActivityAt = Number.parseInt(localStorage.getItem(activityKey) || "0", 10)
      if (!idleLogoutStarted && lastActivityAt && Date.now() - lastActivityAt >= idleTimeoutMs) {
        idleLogoutStarted = true
        logout()
      }
    }

    const activityEvents = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"]
    activityEvents.forEach((eventName) => window.addEventListener(eventName, recordActivity, { passive: true }))
    const idleCheckInterval = window.setInterval(checkIdle, 10 * 1000)
    recordActivity()

    return () => {
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, recordActivity))
      window.clearInterval(idleCheckInterval)
    }
  }, [axiosInstance, isAuthenticated, logout, sessionIdleTimeoutMinutes, user])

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
