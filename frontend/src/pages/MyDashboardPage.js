import React, { useState, useEffect, useCallback } from 'react';
import { useWebSocket } from '../contexts/WebSocketContext.js';
import axiosInstance from '../lib/axiosInstance';
import { useCookies } from 'react-cookie';
import { Link, useNavigate } from 'react-router-dom';
import {
  UserCircle,
  HardDrive,
  Clock,
  AlertTriangle,
  RefreshCw,
  Download,
  Search,
  CheckCircle,
  XCircle,
  MapPin,
  Phone,
  Mail,
  Edit,
  Eye,
  Battery,
  Wifi,
  WifiOff,
  Calendar,
  ChevronRight,
  Settings,
  Sparkles,
  Zap,
  TrendingUp,
  Activity,
  Menu,
  X,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { API_ORIGIN } from '../config/api';

function MyDashboardPage() {
  const navigate = useNavigate();
  const [cookies] = useCookies(['token']);
  const { isConnected, connectionStatus } = useWebSocket();
  const [userInfo, setUserInfo] = useState(null);
  const [myDevices, setMyDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  // Enhanced state for new features
  const [deviceStats, setDeviceStats] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    maintenance: 0,
    lowBattery: 0,
  });
  const [recentAlerts, setRecentAlerts] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc');
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);


  // Dark Mode Logic


  // Enhanced fetch function with proper user device filtering
  const fetchData = useCallback(
    async (showRefreshToast = false) => {
      if (!cookies.token) {
        setError('No authentication token found. Please log in.');
        setLoading(false);
        return;
      }

      if (!showRefreshToast) setLoading(true);
      setRefreshing(true);
      setError(null);

      try {
        console.log('Fetching user profile and assigned devices...');

        // Fetch user profile with proper error handling
        const userRes = await axiosInstance.get(`${API_ORIGIN}/api/users/profile`, {
          headers: { Authorization: `Bearer ${cookies.token}` },
          timeout: 60000,
        });

        console.log('User profile response:', userRes.data);
        const userData = userRes.data.data || userRes.data;
        setUserInfo(userData);

        // Fetch ONLY user's assigned devices with enhanced filtering
        let userDevices = [];

        if (userData.devices && Array.isArray(userData.devices) && userData.devices.length > 0) {
          try {
            // Method 1: Try the specific my-devices endpoint
            try {
              const myDevicesRes = await axiosInstance.get(`${API_ORIGIN}/api/devices/my-devices`, {
                headers: { Authorization: `Bearer ${cookies.token}` },
                timeout: 60000,
              });
              userDevices = myDevicesRes.data?.data || myDevicesRes.data || [];
              console.log('Fetched from my-devices endpoint:', userDevices);
            } catch (myDevicesErr) {
              console.warn('my-devices endpoint failed, trying alternative approach...');

              // Method 2: Fetch all devices and filter by user's assigned devices
              const allDevicesRes = await axiosInstance.get(`${API_ORIGIN}/api/devices`, {
                headers: { Authorization: `Bearer ${cookies.token}` },
                timeout: 60000,
              });

              const allDevices = allDevicesRes.data?.data || allDevicesRes.data || [];
              const userDeviceIds = userData.devices.map((d) => {
                if (typeof d === 'string') return d;
                return d._id || d.id;
              }).filter(Boolean);

              console.log('User device IDs:', userDeviceIds);
              console.log('All devices count:', allDevices.length);

              userDevices = allDevices.filter((device) => {
                const deviceId = device._id || device.id;
                return userDeviceIds.includes(deviceId);
              });

              console.log('Filtered user devices:', userDevices.length);
            }

            // Method 3: If still no devices, try fetching by user ID parameter
            if (userDevices.length === 0 && userData._id) {
              try {
                const userSpecificRes = await axiosInstance.get(`${API_ORIGIN}/api/devices`, {
                  headers: { Authorization: `Bearer ${cookies.token}` },
                  params: { userId: userData._id },
                  timeout: 60000,
                });
                userDevices = userSpecificRes.data?.data || userSpecificRes.data || [];
                console.log('Fetched by userId parameter:', userDevices);
              } catch (userSpecificErr) {
                console.warn('UserId parameter fetch failed:', userSpecificErr.message);
              }
            }
          } catch (deviceError) {
            console.error('Error fetching user devices:', deviceError);
            setError('Your assigned devices could not be loaded. Please retry.');
          }
        } else {
          console.log('No devices assigned to user or devices array is empty');
        }

        console.log('Final user devices:', userDevices);

        setMyDevices(userDevices);

        // Calculate enhanced device statistics
        const activeDevices = userDevices.filter((device) => device.isActive || device.status === 'active').length;
        const maintenanceDevices = userDevices.filter((device) => device.status === 'maintenance').length;
        const lowBatteryDevices = userDevices.filter((device) => {
          const batteryLevel = device.batteryLevel || device.battery;
          return batteryLevel && batteryLevel < 20;
        }).length;

        const stats = {
          total: userDevices.length,
          active: activeDevices,
          inactive: userDevices.length - activeDevices - maintenanceDevices,
          maintenance: maintenanceDevices,
          lowBattery: lowBatteryDevices,
        };

        console.log('Calculated device stats:', stats);
        setDeviceStats(stats);

        // Fetch alerts for user's devices only
        try {
          if (userDevices.length > 0) {
            const userDeviceIds = userDevices.map(d => d._id || d.id);
            const alertsRes = await axiosInstance.get(`${API_ORIGIN}/api/alerts`, {
              headers: { Authorization: `Bearer ${cookies.token}` },
              params: {
                limit: 10,
                deviceIds: userDeviceIds.join(',') // Send device IDs to filter alerts
              },
              timeout: 30000,
            });
            const alertsData = alertsRes.data?.data || alertsRes.data || [];
            setRecentAlerts(alertsData.slice(0, 5));
          } else {
            setRecentAlerts([]);
          }
        } catch (alertErr) {
          console.warn('Failed to fetch alerts:', alertErr);
          setRecentAlerts([]);
        }

        setLastUpdated(new Date());
        if (showRefreshToast) {
          toast.success('Dashboard data refreshed successfully');
        }

        console.log('Dashboard data fetch completed successfully');
      } catch (err) {
        console.error('Error fetching dashboard data:', err);
        const errorMessage = err.response?.data?.message || err.message || 'An unknown error occurred.';
        setError(`Failed to load dashboard data: ${errorMessage}`);

      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cookies.token],
  );

  useEffect(() => {
        if (cookies.token) {
      fetchData();
    } else {
      setLoading(false);
      setError('Please sign in to view your dashboard.');
    }
  }, [cookies.token, fetchData]);

  // Filter and sort devices
  const filteredDevices = myDevices
    .filter((device) => {
      const normalizedSearch = searchTerm.toLowerCase();
      const matchesSearch =
        (device.name || '').toLowerCase().includes(normalizedSearch) ||
        (device.location || '').toLowerCase().includes(normalizedSearch) ||
        (device.type || '').toLowerCase().includes(normalizedSearch);

      const matchesStatus =
        filterStatus === 'all' ||
        (filterStatus === 'active' && (device.isActive || device.status === 'active')) ||
        (filterStatus === 'inactive' && (!device.isActive || device.status === 'inactive')) ||
        (filterStatus === 'maintenance' && device.status === 'maintenance') ||
        (filterStatus === 'low-battery' && device.batteryLevel && device.batteryLevel < 20);

      return matchesSearch && matchesStatus;
    })
    .sort((a, b) => {
      let comparison = 0;
      if (sortBy === 'name') {
        comparison = (a.name || '').localeCompare(b.name || '');
      } else if (sortBy === 'type') {
        comparison = (a.type || '').localeCompare(b.type || '');
      } else if (sortBy === 'status') {
        const statusA = a.isActive ? 'active' : 'inactive';
        const statusB = b.isActive ? 'active' : 'inactive';
        comparison = statusA.localeCompare(statusB);
      } else if (sortBy === 'battery') {
        comparison = (b.batteryLevel || 0) - (a.batteryLevel || 0);
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });

  // Export devices as CSV
  const exportDevices = () => {
    try {
      let csvContent = 'data:text/csv;charset=utf-8,';
      csvContent += 'Name,Type,Location,Status,Battery Level,Signal Strength,Last Active\r\n';

      filteredDevices.forEach((device) => {
        const status = device.isActive ? 'Active' : 'Inactive';
        const lastActive = device.lastActive
          ? new Date(device.lastActive).toLocaleString()
          : device.updatedAt
            ? new Date(device.updatedAt).toLocaleString()
            : 'N/A';
        const battery = device.batteryLevel ? `${device.batteryLevel}%` : 'N/A';
        const signal = device.signalStrength ? `${device.signalStrength}%` : 'N/A';

        csvContent += `"${device.name}","${device.type || 'N/A'}","${device.location || 'N/A'}","${status}","${battery}","${signal}","${lastActive}"\r\n`;
      });

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `my-devices-${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast.success('Devices exported successfully');
    } catch (err) {
      console.error('Error exporting devices:', err);
      toast.error('Failed to export devices');
    }
  };

  // Manual refresh function
  const handleRefresh = () => {
    fetchData(true);
  };

  if (loading && !userInfo) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-slate-900 dark:to-indigo-950 flex items-center justify-center">
        <div className="text-center p-4 sm:p-8">
          <div className="relative mb-6 sm:mb-8">
            <div className="w-16 h-16 sm:w-20 sm:h-20 border-4 border-blue-200 dark:border-blue-800 rounded-full animate-spin border-t-blue-600 dark:border-t-blue-400 mx-auto"></div>
            <Sparkles
              className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 text-blue-600 dark:text-blue-400 animate-pulse"
              size={20}
            />
          </div>
          <div className="space-y-2">
            <p className="text-xl sm:text-2xl font-bold text-gray-700 dark:text-gray-300">Loading Dashboard</p>
            <p className="text-sm sm:text-base text-gray-500 dark:text-gray-400">Fetching your device data...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !userInfo) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-slate-900 dark:to-indigo-950 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl rounded-2xl sm:rounded-3xl shadow-2xl border border-white/20 dark:border-gray-700/50 p-6 sm:p-8 text-center">
          <div className="mb-6">
            <AlertTriangle className="h-16 w-16 sm:h-20 sm:w-20 text-red-500 mx-auto mb-4" />
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mb-3">Dashboard Error</h2>
            <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400 leading-relaxed">{error}</p>
          </div>
          <button
            onClick={() => fetchData()}
            className="w-full px-6 py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl hover:from-blue-700 hover:to-purple-700 transition-all duration-300 font-semibold shadow-lg hover:shadow-xl transform hover:scale-105"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!userInfo) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50/80 via-blue-50/60 to-indigo-50/80 dark:from-gray-900/80 dark:via-slate-900/60 dark:to-indigo-950/80 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white/90 dark:bg-gray-900/90 backdrop-blur-xl rounded-2xl sm:rounded-3xl shadow-2xl border border-white/20 dark:border-gray-700/50 p-6 sm:p-8 text-center">
          <UserCircle className="h-16 w-16 sm:h-20 sm:w-20 text-gray-400 mx-auto mb-6" />
          <h2 className="text-xl sm:text-2xl font-bold text-gray-700 dark:text-gray-300 mb-3">Profile Unavailable</h2>
          <p className="text-sm sm:text-base text-gray-500 dark:text-gray-400 mb-6">Please try refreshing or logging in again</p>
          <button
            onClick={() => window.location.reload()}
            className="w-full px-6 py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-xl hover:from-blue-700 hover:to-purple-700 transition-all duration-300 font-semibold shadow-lg hover:shadow-xl transform hover:scale-105"
          >
            Refresh Page
          </button>
        </div>
      </div>
    );
  }

  const onlineRate = deviceStats.total ? Math.round((deviceStats.active / deviceStats.total) * 100) : 0;
  const displayName = userInfo.fullName || userInfo.name || userInfo.username || 'there';
  const formatSeen = (value) => {
    if (!value) return 'No recent signal';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'No recent signal';
    const elapsed = Math.max(0, Date.now() - date.getTime());
    if (elapsed < 60000) return 'Just now';
    if (elapsed < 3600000) return `${Math.floor(elapsed / 60000)} min ago`;
    if (elapsed < 86400000) return `${Math.floor(elapsed / 3600000)} hr ago`;
    return date.toLocaleDateString();
  };
  return (
    <div className="fleet-page">
      <section className="fleet-heading">
        <div><div className="fleet-eyebrow"><span className={`fleet-live ${isConnected ? 'on' : ''}`} /> {isConnected ? 'LIVE TELEMETRY' : 'FLEET MONITORING'}</div><h1>Good day, {displayName.split(' ')[0]}</h1><p>Hereâ€™s the current health of your connected devices.</p></div>
        <div className="fleet-heading-actions"><div className="fleet-updated"><Clock size={15} /><span>Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div><button className="fleet-button secondary" onClick={handleRefresh} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'fleet-spin' : ''} /> Refresh</button><button className="fleet-button primary" onClick={() => navigate('/devices')}><HardDrive size={15} /> Device inventory</button></div>
      </section>
      {error && <div className="fleet-notice"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => fetchData()}>Retry</button></div>}
      <section className="fleet-kpis">
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Registered devices</span><span className="fleet-kpi-icon blue"><HardDrive size={17} /></span></div><strong>{deviceStats.total}</strong><small>Devices assigned to your account</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Online now</span><span className="fleet-kpi-icon green"><Wifi size={17} /></span></div><strong>{deviceStats.active}<em>/{deviceStats.total}</em></strong><div className="fleet-progress"><span style={{ width: `${onlineRate}%` }} /></div><small>{onlineRate}% fleet availability</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Needs attention</span><span className="fleet-kpi-icon amber"><AlertTriangle size={17} /></span></div><strong>{myDevices.filter(device => !(device.isActive || device.status === 'active') || (Number.isFinite(Number(device.batteryLevel ?? device.battery)) && Number(device.batteryLevel ?? device.battery) < 20)).length}</strong><small>{deviceStats.inactive} offline <i>Â·</i> {deviceStats.lowBattery} low battery</small></article>
        <article className="fleet-kpi"><div className="fleet-kpi-top"><span>Maintenance</span><span className="fleet-kpi-icon violet"><Settings size={17} /></span></div><strong>{deviceStats.maintenance}</strong><small>Devices currently in service</small></article>
      </section>
      <section className="fleet-content-grid">
        <div className="fleet-panel fleet-inventory"><div className="fleet-panel-header"><div><h2>Device inventory</h2><p>Monitor status and jump into device telemetry.</p></div><button className="fleet-icon-action" onClick={exportDevices} title="Export device list"><Download size={17} /></button></div>
          <div className="fleet-toolbar"><label className="fleet-filter-search"><Search size={16} /><input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Find a device or location" /></label><select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} aria-label="Filter by status"><option value="all">All status</option><option value="active">Online</option><option value="inactive">Offline</option><option value="maintenance">Maintenance</option><option value="low-battery">Low battery</option></select></div>
          <div className="fleet-table-wrap"><table className="fleet-table"><thead><tr><th>DEVICE</th><th>STATUS</th><th>BATTERY</th><th>LOCATION</th><th>LAST SIGNAL</th><th></th></tr></thead><tbody>
            {filteredDevices.map(device => { const id = device._id || device.id; const online = device.isActive || device.status === 'active'; const battery = device.batteryLevel === null && device.battery === null ? Number.NaN : Number(device.batteryLevel ?? device.battery); return <tr key={id} onClick={() => navigate(`/devices/${id}`)}><td><div className="fleet-device-cell"><span className={`fleet-device-glyph ${online ? 'online' : 'offline'}`}><Activity size={16} /></span><span><strong>{device.name || 'Unnamed device'}</strong><small>{device.type || 'Sensor device'}</small></span></div></td><td><span className={`fleet-status ${online ? 'online' : device.status === 'maintenance' ? 'maintenance' : 'offline'}`}><i />{device.status === 'maintenance' ? 'Maintenance' : online ? 'Online' : 'Offline'}</span></td><td><span className={`fleet-battery ${battery && battery < 20 ? 'low' : ''}`}><Battery size={15} />{Number.isFinite(battery) ? `${battery}%` : 'â€”'}</span></td><td><span className="fleet-location"><MapPin size={14} />{device.location || 'Unassigned'}</span></td><td className="fleet-last-seen">{formatSeen(device.lastActive || device.updatedAt)}</td><td><ChevronRight size={16} className="fleet-row-arrow" /></td></tr> })}
            {filteredDevices.length === 0 && <tr><td colSpan="6"><div className="fleet-empty"><HardDrive size={24} /><strong>{myDevices.length ? 'No devices match your filters' : 'No devices assigned yet'}</strong><span>{myDevices.length ? 'Try another search or status.' : 'Your assigned sensors will appear here when connected.'}</span></div></td></tr>}
          </tbody></table></div>
          <div className="fleet-table-footer"><span>Showing <strong>{filteredDevices.length}</strong> of <strong>{deviceStats.total}</strong> devices</span><Link to="/devices">Open device management <ChevronRight size={14} /></Link></div>
        </div>
        <aside className="fleet-panel fleet-alerts"><div className="fleet-panel-header"><div><h2>Recent alerts</h2><p>Events that may need your attention.</p></div><Link className="fleet-alert-count" to="/alerts">{recentAlerts.length} active</Link></div>
          <div className="fleet-alert-list">{recentAlerts.length ? recentAlerts.slice(0, 6).map((alert, index) => <div className="fleet-alert-row" key={alert._id || alert.id || index}><span className={`fleet-alert-mark ${(alert.severity || '').toLowerCase()}`}><AlertTriangle size={15} /></span><div><strong>{alert.message || `Alert from ${alert.deviceName || 'sensor'}`}</strong><span>{alert.deviceName || 'Device event'} <i>Â·</i> {formatSeen(alert.timestamp || alert.createdAt)}</span></div></div>) : <div className="fleet-alert-empty"><span><CheckCircle size={19} /></span><strong>All quiet</strong><p>No active device alerts right now.</p></div>}</div>
          <Link to="/alerts" className="fleet-alert-link">View alert center <ChevronRight size={14} /></Link>
        </aside>
      </section>
      <footer className="fleet-footer"><span><span className={`fleet-live ${isConnected ? 'on' : ''}`} /> {isConnected ? 'Telemetry stream connected' : `Connection: ${connectionStatus.status}`}</span><span>Device status reflects the latest server data.</span></footer>
    </div>
  );
}

export default MyDashboardPage;
