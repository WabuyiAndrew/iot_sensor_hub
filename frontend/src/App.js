"use client"

import { BrowserRouter, Link } from "react-router-dom"
import { AnimatePresence } from "framer-motion"
import { Route, Routes, useLocation } from "react-router-dom"
import { CookiesProvider } from "react-cookie"
import { Toaster } from "react-hot-toast"
import axios from "axios"

// Context Providers
import ErrorBoundary from "./components/ErrorBoundary"
import { PageContextProvider } from "./store/PageContext.js"
import { AuthProvider } from "./contexts/AuthContext"
import { WebSocketProvider } from "./contexts/WebSocketContext.js"
import { ToastProvider } from "./hooks/use-toast"
import { useAuth } from "./contexts/AuthContext.js"
import { useWebSocket } from "./contexts/WebSocketContext.js"
import { GlobalAlertsProvider } from "./contexts/GlobalAlertsContext"

// Components
import LandingPage from "./components/LandingPage.js"
import Login from "./components/Login.js"
import ResetPassword from "./components/ResetPassword.js"
import BlogPost from "./components/BlogPost.tsx"
import BlogListing from "./components/BlogListing.tsx"
import BlogAdminPage from "./components/BlogAdminPage.tsx"
import HomePage from "./components/HomePage.js"
import ConnectionStatus from "./components/ConnectionStatus"

// Pages
import DashboardPage from "./components/Content/Dashboard.js"
import DevicesPage from "./pages/DevicesPage.js"
import UsersPage from "./pages/UsersPage.js"
import MapPage from "./pages/MapPage.js"
import MyDashboardPage from "./pages/MyDashboardPage.js"
import DeviceDetailsPage from "./pages/DeviceDetailsPage.js"
// import MyProfile from "./components/Content/MyProfile.js"
// import EditProfile from "./components/Content/EditProfile.js"
import ChangePassword from "./components/Content/ChangePassword.js"
import TankTypeManagementPage from "./pages/TankTypeManagementPage.js"
import TankDetailsPage from "./pages/TankDetailsPage.js"
import AlertsPage from "./pages/AlertsPage.js"
// import SystemMonitoringPage from "./pages/SystemMonitoringPage.js"

axios.defaults.withCredentials = true

function RoutesWithAnimation() {
  const location = useLocation()
  const { connectionStatus, manualReconnect } = useWebSocket()

  return (
    <>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.key}>
          {/* Public Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/blog" element={<BlogListing />} />
          <Route path="/blog/:slug" element={<BlogPost />} />

          {/* Authentication Routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          {/* Protected Routes - HomePage now acts as a Layout */}
          <Route element={<HomePage />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/users" element={<UsersPage />} />
            <Route path="/admin/blog" element={<BlogAdminPage />} />
            <Route path="/my-dashboard" element={<MyDashboardPage />} />
            <Route path="/devices/:deviceId" element={<DeviceDetailsPage />} />
            <Route path="/map" element={<MapPage />} />
            {/* <Route path="/myprofile" element={<MyProfile />} /> */}
            {/* <Route path="/editprofile" element={<EditProfile />} /> */}
            <Route path="/changepassword" element={<ChangePassword />} />
            <Route path="/tanks" element={<TankTypeManagementPage />} />
            <Route path="/tank-details/:tankId" element={<TankDetailsPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            {/* <Route path="/system-monitoring" element={<SystemMonitoringPage />} /> */}
          </Route>

          {/* Enhanced 404 Page */}
          <Route
            path="*"
            element={
              <main className="site-page site-not-found">
                <section className="site-not-found-card" aria-labelledby="not-found-title">
                  <Link className="site-brand site-not-found-brand" to="/" aria-label="bonaa home">
                    <span className="site-brand-mark" aria-hidden="true">b</span>
                    <span>bonaa<small>CONNECTED IOT PLATFORM</small></span>
                  </Link>
                  <p className="site-kicker"><span /> PAGE NOT FOUND</p>
                  <p className="site-not-found-code" aria-hidden="true">404</p>
                  <h1 id="not-found-title">This page isn’t connected.</h1>
                  <p className="site-not-found-copy">The address may be incorrect, or the page may have moved.</p>
                  <Link className="site-button site-button-yellow" to="/">Return to bonaa</Link>
                </section>
              </main>
            }
          />
        </Routes>
      </AnimatePresence>

      {/* Enhanced Toast Configuration */}
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: "#363636",
            color: "#fff",
            borderRadius: "12px",
            padding: "16px",
            fontSize: "14px",
            fontWeight: "500",
            boxShadow: "0 10px 25px rgba(0, 0, 0, 0.1)",
          },
          success: {
            iconTheme: {
              primary: "#10B981",
              secondary: "#fff",
            },
            style: {
              background: "linear-gradient(135deg, #10B981, #059669)",
            },
          },
          error: {
            iconTheme: {
              primary: "#EF4444",
              secondary: "#fff",
            },
            style: {
              background: "linear-gradient(135deg, #EF4444, #DC2626)",
            },
          },
          loading: {
            iconTheme: {
              primary: "#3B82F6",
              secondary: "#fff",
            },
            style: {
              background: "linear-gradient(135deg, #3B82F6, #2563EB)",
            },
          },
        }}
      />

      <ConnectionStatus connectionStatus={connectionStatus} onReconnect={manualReconnect} />
    </>
  )
}

function App() {
  return (
    <ErrorBoundary>
      <PageContextProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <CookiesProvider>
            <AuthProvider>
              <WebSocketProvider>
                <GlobalAlertsProvider>
                  <ToastProvider>
                    <RoutesWithAnimation />
                  </ToastProvider>
                </GlobalAlertsProvider>
              </WebSocketProvider>
            </AuthProvider>
          </CookiesProvider>
        </BrowserRouter>
      </PageContextProvider>
    </ErrorBoundary>
  )
}

export default App
