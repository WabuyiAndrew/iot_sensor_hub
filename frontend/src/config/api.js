const configuredApiUrl = process.env.REACT_APP_BASE_URL?.trim()

if (!configuredApiUrl) {
  throw new Error("Missing REACT_APP_BASE_URL. Set it in frontend/.env.")
}

export const API_ORIGIN = configuredApiUrl.replace(/\/+$/, "")
export const API_ROOT = `${API_ORIGIN}/api`
export const WEBSOCKET_URL = API_ORIGIN.replace(/^http/, "ws")
