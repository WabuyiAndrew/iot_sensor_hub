import { API_ROOT } from "../config/api"
import { getUserFacingError } from "../lib/userFacingErrors"

const API_BASE_URL = API_ROOT

// Generic API call function
const apiCall = async (endpoint, method = 'GET', data = null) => {
    const url = `${API_BASE_URL}${endpoint}`;
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
    };

    const config = {
        method,
        headers,
        credentials: 'include',
    };

    if (data) {
        config.body = JSON.stringify(data);
    }

    try {
        const response = await fetch(url, config);

        const responseData = await response.json();

        if (!response.ok) {
            const errorMessage = getUserFacingError({ status: response.status, data: responseData });
            const error = new Error(errorMessage);
            error.status = response.status;
            error.data = responseData;
            throw error;
        }

        return responseData;
    } catch (error) {
        console.error('API call error:', error);
        if (!error.status) error.message = getUserFacingError(error);
        throw error; // Re-throw to be caught by calling component
    }
};

// --- Authentication API Calls ---
export const login = async (emailid, password) => apiCall('/users/login', 'POST', { emailid, password });
export const getProfile = async () => apiCall('/users/profile');

// --- Device API Calls ---
export const getAllDevices = async (filters = {}) => {
    const queryParams = new URLSearchParams(filters).toString();
    return apiCall(`/devices${queryParams ? `?${queryParams}` : ''}`);
};
export const getDeviceById = async (id) => apiCall(`/devices/${id}`);
export const createDevice = async (deviceData) => apiCall('/devices', 'POST', deviceData);
export const updateDevice = async (id, deviceData) => apiCall(`/devices/${id}`, 'PUT', deviceData);
export const deleteDevice = async (id) => apiCall(`/devices/${id}`, 'DELETE');
export const getMyDevicesSensorData = async () => apiCall('/devices/my-devices-sensor-data');
export const getDeviceHistory = async (deviceId, params = {}) => {
    const queryParams = new URLSearchParams(params).toString();
    return apiCall(`/devices/${deviceId}/data${queryParams ? `?${queryParams}` : ''}`);
};
export const getLatestSensorData = async (deviceId) => apiCall(`/devices/${deviceId}/latest`);
export const getDeviceStats = async () => apiCall('/devices/stats');
export const getWaterTankDevices = async () => apiCall('/devices/water-tank');
export const getUltrasonicLevel = async (deviceId) => apiCall(`/devices/${deviceId}/ultrasonic-level`);


// --- Tank Type API Calls ---
export const getAllTankTypes = async () => apiCall('/tank-types');
export const getTankTypeById = async (id) => apiCall(`/tank-types/${id}`);

// --- Sensor Data Ingestion (for testing, usually devices send directly) ---
export const sendRawSensorData = async (rawHexString) => apiCall('/sensor/raw-data', 'POST', { rawHexString });
