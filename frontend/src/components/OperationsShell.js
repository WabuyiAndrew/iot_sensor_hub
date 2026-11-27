import React, { useState } from "react"
import { ChevronRight, HardDrive, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, UserCircle, Wifi, X } from "lucide-react"
import { Outlet, useLocation, useNavigate } from "react-router-dom"
import PlatformMark from "./PlatformMark"
import "./OperationsShell.css"

const TITLES = { "/dashboard": "Fleet overview", "/my-dashboard": "My workspace", "/devices": "Devices", "/users": "Team members", "/alerts": "Alerts", "/map": "Live map", "/tanks": "Asset types", "/admin/blog": "Knowledge base", "/changepassword": "Account security" }

export default function OperationsShell({ open, setOpen, darkMode, toggleDarkMode, authUser, logout, globalSearchTerm, setGlobalSearchTerm, dropdownOpen, setDropdownOpen, systemHealth, systemConnected, isUsingRealtime, systemError, isHealthy, isDegraded, isUnhealthy, userCanViewTanks, tankAccessLoading, tankAccessError, processedGlobalAlerts, alertsError, userError, filteredSidebarItems }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const title = TITLES[location.pathname] || (location.pathname.startsWith("/devices/") ? "Device details" : location.pathname.startsWith("/tank-details/") ? "Tank details" : "Operations")
  const activePath = (path) => path === "/devices" ? location.pathname.startsWith("/devices") : path === "/tanks" ? location.pathname.startsWith("/tanks") || location.pathname.startsWith("/tank-details") : location.pathname === path
  const labels = { "Admin Dashboard": "Overview", "My Dashboard": "Overview", "Tank Types": "Asset types", "Blog Admin": "Knowledge base" }

  return <div className={`ops-app ${darkMode ? "dark" : ""}`}>
    <aside className={`ops-sidebar ${open ? "" : "ops-sidebar-collapsed"} ${mobileNavOpen ? "ops-sidebar-mobile-open" : ""}`}>
      <div className="ops-brand"><div className="ops-brand-mark"><PlatformMark size={24} /></div><div className="ops-brand-name">bonaa<small>CONNECTED IOT PLATFORM</small></div><button className="ops-icon-button ops-collapse" onClick={() => setOpen(!open)} aria-label="Toggle desktop sidebar">{open ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}</button><button className="ops-icon-button ops-sidebar-mobile-close" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation"><X size={18} /></button></div>
      <div className="ops-workspace"><div className="ops-workspace-icon">{(authUser?.fullName || authUser?.username || "U").charAt(0).toUpperCase()}</div><div><strong>IoT operations</strong><span>Production workspace</span></div><ChevronRight size={15} /></div>
      <div className="ops-nav-label">WORKSPACE</div>
      <nav className="ops-nav">{filteredSidebarItems.map(item => <button key={item.path} className={`ops-nav-item ${activePath(item.path) ? "active" : ""}`} title={!open ? item.name : undefined} onClick={() => { navigate(item.path); setMobileNavOpen(false) }}><span className="ops-nav-icon">{item.icon}</span><span className="ops-nav-text">{labels[item.name] || item.name}</span></button>)}</nav>
      {open && <div className="ops-sidebar-bottom"><div className="ops-connection"><span className={`ops-live-dot ${systemConnected ? "live" : ""}`} /><div><strong>{systemConnected ? "Connected" : "Reconnecting"}</strong><span>Telemetry stream</span></div><Wifi size={15} /></div><div className="ops-user"><div className="ops-avatar">{(authUser?.fullName || authUser?.username || "U").charAt(0).toUpperCase()}</div><div className="ops-user-text"><strong>{authUser?.fullName || authUser?.username || authUser?.emailid}</strong><span>{authUser?.role} account</span></div><button onClick={logout} className="ops-icon-button" title="Sign out"><LogOut size={17} /></button></div></div>}
    </aside>
    {mobileNavOpen && <button className="ops-mobile-overlay" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation overlay" />}
    <div className="ops-main">
      <header className="ops-topbar"><button className="ops-mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation" aria-expanded={mobileNavOpen}><Menu size={20} /></button><div className="ops-breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{title}</strong></div>
        <label className="ops-search"><Search size={17} /><input aria-label="Search workspace" placeholder="Search devices, alerts, locations..." value={globalSearchTerm} onChange={e => setGlobalSearchTerm(e.target.value)} />{globalSearchTerm && <button type="button" onClick={() => setGlobalSearchTerm("")} aria-label="Clear search"><X size={15} /></button>}<kbd>âŒ˜ K</kbd></label>
        <div className="ops-top-actions"><div className="ops-health"><span className={`ops-live-dot ${systemConnected ? "live" : ""}`} /><span>{systemError ? "Health check unavailable" : systemHealth?.status === "healthy" ? "All systems normal" : systemHealth?.status || "System status"}</span></div><button className="ops-icon-button" title={darkMode ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleDarkMode}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button><button className="ops-primary-button" onClick={() => navigate("/devices")}><HardDrive size={16} /><span>Devices</span></button><div className="ops-profile-wrap"><button className="ops-avatar ops-profile-button" onClick={() => setDropdownOpen(!dropdownOpen)} aria-label="Account menu">{(authUser?.fullName || authUser?.username || "U").charAt(0).toUpperCase()}</button>{dropdownOpen && <div className="ops-profile-menu"><strong>{authUser?.fullName || authUser?.username}</strong><span>{authUser?.emailid}</span><button onClick={() => navigate("/changepassword")}><UserCircle size={15} /> Account settings</button><button onClick={logout}><LogOut size={15} /> Sign out</button></div>}</div></div>
      </header>
      <main className="ops-content"><Outlet context={{ userRole: authUser?.role, canViewTankTypes: userCanViewTanks, globalAlerts: processedGlobalAlerts, systemHealth, isHealthy, isDegraded, isUnhealthy, userInfo: authUser, isRealtimeConnected: systemConnected, isUsingRealtime, hasErrors: { system: !!systemError, alerts: !!alertsError, tankAccess: !!tankAccessError, user: !!userError }, tankAccessLoading }} /></main>
    </div>
  </div>
}

