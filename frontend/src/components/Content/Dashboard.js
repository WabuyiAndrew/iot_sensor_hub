"use client"

import { useState, useCallback, useMemo, useEffect } from "react"
import { Line } from "react-chartjs-2"
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js"
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Download,
  RefreshCw,
  Server,
  XCircle,
  HardDrive,
  Wifi,
  ChevronRight,
  MapPin,
} from "lucide-react"
import { useRealtimeData } from "../../hooks/useRealtimeData"
import { useSystemMonitoring } from "../../hooks/useSystemMonitoring"
import { useRealtimeChartData } from "../../hooks/useRealTimeCharts"
import { useGlobalAlertsIntegration } from "../../hooks/useGlobalAlertsIntegration"
import toast from "react-hot-toast"
import { useNavigate } from "react-router-dom"

// Register ChartJS components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
)

export default function Dashboard() {
  const navigate = useNavigate();
  const [hasTimedOut, setHasTimedOut] = useState(false)

  // Realtime dashboard data
  const {
    data: dashboardData,
    loading: dashboardLoading,
    connectionStatus,
    isConnected,
    refresh: refreshDashboard,
  } = useRealtimeData("dashboard_stats", {
    cacheKey: "dashboard_data_cache",
    enablePersistence: true,
  })

  // Realtime devices data
  const { data: devicesData, refresh: refreshDevices } = useRealtimeData("recent_devices", {
    cacheKey: "devices_cache",
    enablePersistence: true,
  })

  // System monitoring with WebSocket optimization
  const {
    systemHealth,
    systemStats,
    loading: systemLoading,
    manualRefresh: refreshSystem,
    isHealthy,
    isDegraded,
    isUnhealthy,
  } = useSystemMonitoring({
    enableHealthCheck: true,
    enableStats: true,
  })

  // Realtime sensor data
  const {
    chartData: realtimeChartData,
    currentValues: realtimeCurrentValues,
    isConnected: realtimeConnected,
  } = useRealtimeChartData("dashboard", ["temperature", "humidity", "pm2_5", "co2"], {
    maxDataPoints: 24,
    updateInterval: 2000,
    enableSmoothing: true,
  })

  // Global alerts integration
  const {
    activeAlerts,
    devices,
    loading: alertsLoading,
    error: alertsError,
    refreshAlerts,
  } = useGlobalAlertsIntegration()

  // Memoized dashboard stats with fallback values
  const dashboardStats = useMemo(() => ({
    totalUsers: dashboardData?.totalUsers || 0,
    activeDevices: devices?.filter(d => d.isActive).length || 0,
    offlineDevices: devices?.filter(d => !d.isActive).length || 0,
    totalDevices: devices?.length || 0,
    dataTransmissions: dashboardData?.dataTransmissions || 0,
    alertsCount: activeAlerts?.length || 0,
    systemUptime: systemHealth?.uptime || 0,
    avgResponseTime: 150,
  }), [dashboardData, devices, activeAlerts, systemHealth])

  // Memoized recent alerts
  const recentAlerts = useMemo(() => {
    if (activeAlerts && Array.isArray(activeAlerts)) {
      return activeAlerts.slice(0, 8).map((alert, index) => ({
        id: alert._id || alert.id || index.toString(),
        type: alert.severity || alert.type || "info",
        message: alert.message || `Alert from ${alert.deviceName || "Unknown Device"}`,
        time: alert.createdAt ? new Date(alert.createdAt).toLocaleString() : "Unknown time",
        deviceId: alert.deviceId,
        deviceName: alert.deviceName,
        severity: alert.severity || "medium",
      }))
    }
    return []
  }, [activeAlerts])

  // Memoized recent devices
  const recentDevices = useMemo(() => {
    if (devices && Array.isArray(devices)) {
      return devices.slice(0, 8).map((device) => ({
        id: device._id || device.id,
        name: device.name || "Unknown Device",
        status: device.isActive ? "online" : "offline",
        lastSeen: device.lastActive
          ? new Date(device.lastActive).toLocaleString()
          : device.updatedAt
            ? new Date(device.updatedAt).toLocaleString()
            : "Unknown",
        type: device.type || "sensor",
        location: device.location || "Unknown",
      }))
    }
    return []
  }, [devices])

  // Generate chart data
  const chartData = useMemo(() => {
    const temperatureData = (realtimeChartData.temperature || []).slice(-24);
    return {
      systemMetrics: {
        labels: temperatureData.map((point) => point.timestamp ? new Date(point.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""),
        datasets: [{
          label: "Temperature (°C)",
          data: temperatureData.map((point) => point.value ?? point.y ?? null),
          borderColor: "#dc451f",
          backgroundColor: "rgba(220, 69, 31, 0.10)",
          pointRadius: 0,
          pointHoverRadius: 4,
          borderWidth: 2,
          tension: 0.28,
          fill: true,
        }],
      },
    };
  }, [realtimeChartData]);
  // Chart options
  const getChartOptions = useCallback(
    (title, yAxisLabel = "") => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          labels: {
            usePointStyle: true,
            padding: 15,
            font: {
              size: 12,
            },
          },
        },
        title: {
          display: !!title,
          text: title,
          font: { size: 14, weight: "bold" },
          padding: { bottom: 15 },
        },
      },
      scales: yAxisLabel
        ? {
            y: {
              beginAtZero: true,
              title: {
                display: true,
                text: yAxisLabel,
                font: {
                  size: 11,
                },
              },
              ticks: {
                font: {
                  size: 10,
                },
              },
            },
            x: {
              ticks: {
                font: {
                  size: 10,
                },
              },
            },
          }
        : {
            x: {
              ticks: {
                font: {
                  size: 10,
                },
              },
            },
          },
      animation: {
        duration: 750,
        easing: "easeInOutQuart",
      },
    }),
    [],
  )

  // Export functionality
  const exportData = useCallback(
    async (format = "csv") => {
      try {
        const dataToExport = {
          stats: dashboardStats,
          systemHealth,
          systemStats,
          alerts: recentAlerts,
          devices: recentDevices,
          exportedAt: new Date().toISOString(),
        }

        if (format === "json") {
          const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: "application/json" })
          const url = window.URL.createObjectURL(blob)
          const link = document.createElement("a")
          link.href = url
          link.setAttribute("download", `dashboard-export-${new Date().toISOString().split("T")[0]}.json`)
          document.body.appendChild(link)
          link.click()
          link.remove()
          window.URL.revokeObjectURL(url)
        } else {
          // CSV format
          let csvContent = "data:text/csv;charset=utf-8,"
          csvContent += "Metric,Value,Timestamp\r\n"
          csvContent += `Total Users,${dashboardStats.totalUsers},${new Date().toISOString()}\r\n`
          csvContent += `Active Devices,${dashboardStats.activeDevices},${new Date().toISOString()}\r\n`
          csvContent += `Offline Devices,${dashboardStats.offlineDevices},${new Date().toISOString()}\r\n`
          csvContent += `Data Transmissions,${dashboardStats.dataTransmissions},${new Date().toISOString()}\r\n`
          csvContent += `System Status,${systemHealth?.status || "Unknown"},${new Date().toISOString()}\r\n`

          const encodedUri = encodeURI(csvContent)
          const link = document.createElement("a")
          link.setAttribute("href", encodedUri)
          link.setAttribute("download", `dashboard-export-${new Date().toISOString().split("T")[0]}.csv`)
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
        }

        toast.success(`Data exported successfully as ${format.toUpperCase()}`)
      } catch (err) {
        console.error("Export error:", err)
        toast.error("Failed to export data")
      }
    },
    [dashboardStats, systemHealth, systemStats, recentAlerts, recentDevices],
  )

  // Manual refresh all data
  const handleManualRefresh = useCallback(() => {
    refreshDashboard()
    refreshAlerts()
    refreshDevices()
    refreshSystem()
    toast.success("Dashboard refreshed")
  }, [refreshDashboard, refreshAlerts, refreshDevices, refreshSystem])

  const getStatusIcon = () => {
    if (systemLoading) return <Activity className="w-5 h-5 animate-spin text-blue-500" />
    if (isHealthy) return <CheckCircle className="w-5 h-5 text-green-500" />
    if (isDegraded) return <AlertTriangle className="w-5 h-5 text-yellow-500" />
    if (isUnhealthy) return <XCircle className="w-5 h-5 text-red-500" />
    return <Server className="w-5 h-5 text-gray-500" />
  }

  const loading = dashboardLoading && !dashboardData && !hasTimedOut

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (dashboardLoading && !dashboardData) {
        console.log("[andy] Dashboard data request timed out, using fallback data")
        setHasTimedOut(true)
        toast.error("Dashboard data loading timed out. Using cached data.", {
          duration: 4000,
        })
      }
    }, 15000) // 15 second timeout

    return () => clearTimeout(timeoutId)
  }, [dashboardLoading, dashboardData])

  useEffect(() => {
    if (!isConnected && !hasTimedOut) {
      const warningTimeout = setTimeout(() => {
        toast.error("Real-time connection lost. Dashboard may show stale data.", {
          duration: 6000,
        })
      }, 10000)

      return () => clearTimeout(warningTimeout)
    }
  }, [isConnected, hasTimedOut])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-lg font-medium text-gray-700 dark:text-gray-300">Loading Dashboard...</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">Connecting to real-time data</p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-4">
            This is taking longer than usual. Check your connection.
          </p>
        </div>
      </div>
    )
  }

  const hasTelemetry = Boolean(realtimeChartData.temperature && realtimeChartData.temperature.length);
  const adminUptime = systemHealth?.uptime;
  const displayUptime = typeof adminUptime === "number" ? `${Math.floor(adminUptime / 86400)}d ${Math.floor((adminUptime % 86400) / 3600)}h` : "—";
  return (
    <div className="fleet-page admin-fleet-page">
      <section className="fleet-heading">
        <div><div className="fleet-eyebrow"><span className={`fleet-live ${realtimeConnected ? 'on' : ''}`} /> {realtimeConnected ? 'LIVE OPERATIONS' : 'OPERATIONS OVERVIEW'}</div><h1>Fleet overview</h1><p>Monitor platform health, connected devices, and events across your deployment.</p></div>
        <div className="fleet-heading-actions"><div className="fleet-updated">{getStatusIcon()}<span>{systemHealth?.status || connectionStatus || 'Checking platform'}</span></div><button className="fleet-button secondary" onClick={handleManualRefresh}><RefreshCw size={15} /> Refresh</button><button className="fleet-button primary" onClick={() => exportData('csv')}><Download size={15} /> Export report</button></div>
      </section>
      <section className="fleet-kpis admin-kpis">
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Registered devices</span><span className="fleet-kpi-icon blue"><HardDrive size={17} /></span></div><strong>{dashboardStats.totalDevices.toLocaleString()}</strong><small>Across all customer workspaces</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Online</span><span className="fleet-kpi-icon green"><Wifi size={17} /></span></div><strong>{dashboardStats.activeDevices.toLocaleString()}<em>/{dashboardStats.totalDevices}</em></strong><div className="fleet-progress"><span style={{ width: `${dashboardStats.totalDevices ? Math.round(dashboardStats.activeDevices / dashboardStats.totalDevices * 100) : 0}%` }} /></div><small>Currently reporting telemetry</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Active alerts</span><span className="fleet-kpi-icon amber"><AlertTriangle size={17} /></span></div><strong>{dashboardStats.alertsCount.toLocaleString()}</strong><small>{dashboardStats.offlineDevices} devices currently offline</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Platform uptime</span><span className="fleet-kpi-icon violet"><Activity size={17} /></span></div><strong>{displayUptime}</strong><small>{dashboardStats.totalUsers.toLocaleString()} registered users</small></article>
      </section>
      <section className="fleet-content-grid admin-content-grid">
        <div className="fleet-panel admin-telemetry"><div className="fleet-panel-header"><div><h2>Telemetry stream</h2><p>{hasTelemetry ? 'Temperature readings from connected sensors.' : 'Live sensor history will appear when telemetry is available.'}</p></div><span className={`admin-source-pill ${realtimeConnected ? 'connected' : ''}`}><span className={`fleet-live ${realtimeConnected ? 'on' : ''}`} />{realtimeConnected ? 'Streaming' : 'Waiting for data'}</span></div>
          {hasTelemetry ? <div className="admin-chart"><Line data={chartData.systemMetrics} options={getChartOptions('Temperature history', '°C')} /></div> : <div className="admin-chart-empty"><Activity size={24} /><strong>No telemetry history yet</strong><span>Connect a device and send sensor readings to populate this chart.</span></div>}
          <div className="admin-telemetry-stats"><div><span>Latest temperature</span><strong>{realtimeCurrentValues.temperature?.value != null ? `${Number(realtimeCurrentValues.temperature.value).toFixed(1)} °C` : '—'}</strong></div><div><span>Air quality</span><strong>{realtimeCurrentValues.pm2_5?.value != null ? `${Number(realtimeCurrentValues.pm2_5.value).toFixed(1)} µg/m³` : '—'}</strong></div><div><span>Data transmissions</span><strong>{dashboardStats.dataTransmissions.toLocaleString()}</strong></div></div>
        </div>
        <aside className="fleet-panel fleet-alerts"><div className="fleet-panel-header"><div><h2>Alert center</h2><p>Recent events requiring review.</p></div><span className="fleet-alert-count">{recentAlerts.length} active</span></div><div className="fleet-alert-list">{recentAlerts.length ? recentAlerts.slice(0, 6).map((alert, index) => <div className="fleet-alert-row" key={alert.id || index}><span className={`fleet-alert-mark ${(alert.severity || '').toLowerCase()}`}><AlertTriangle size={15} /></span><div><strong>{alert.message}</strong><span>{alert.deviceName || 'Device event'} <i>·</i> {alert.time}</span></div></div>) : <div className="fleet-alert-empty"><span><CheckCircle size={19} /></span><strong>No active alerts</strong><p>There are no events requiring attention.</p></div>}</div><button className="fleet-alert-link admin-link-button" onClick={() => navigate('/alerts')}>Open alert center <ChevronRight size={14} /></button></aside>
      </section>
      <section className="fleet-panel admin-devices-panel"><div className="fleet-panel-header"><div><h2>Device health</h2><p>Latest status across the connected fleet.</p></div><button className="fleet-button secondary" onClick={() => navigate('/devices')}>View all devices <ChevronRight size={14} /></button></div><div className="fleet-table-wrap"><table className="fleet-table"><thead><tr><th>DEVICE</th><th>STATUS</th><th>TYPE</th><th>LOCATION</th><th>LAST SIGNAL</th></tr></thead><tbody>{recentDevices.length ? recentDevices.slice(0, 7).map(device => <tr key={device.id} onClick={() => navigate(`/devices/${device.id}`)}><td><div className="fleet-device-cell"><span className={`fleet-device-glyph ${device.status === 'online' ? 'online' : 'offline'}`}><Activity size={16} /></span><span><strong>{device.name}</strong><small>Device</small></span></div></td><td><span className={`fleet-status ${device.status === 'online' ? 'online' : 'offline'}`}><i />{device.status === 'online' ? 'Online' : 'Offline'}</span></td><td>{device.type}</td><td><span className="fleet-location"><MapPin size={14} />{device.location}</span></td><td className="fleet-last-seen">{device.lastSeen}</td></tr>) : <tr><td colSpan="5"><div className="fleet-empty"><HardDrive size={24} /><strong>No devices found</strong><span>Registered devices will appear here.</span></div></td></tr>}</tbody></table></div></section>
      <footer className="fleet-footer"><span><span className={`fleet-live ${realtimeConnected ? 'on' : ''}`} /> {realtimeConnected ? 'Real-time data connected' : 'Showing latest available data'}</span><span>System uptime: {displayUptime}</span></footer>
    </div>
  );
}
