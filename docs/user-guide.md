# bonaa user guide

This guide describes the current web application. Menu entries and available actions depend on your role.

## Sign in and sign out

1. Open the bonaa site and choose **Log in**.
2. Enter the account credentials provided by your administrator.
3. Select **Remember me** only on a device you control. It extends the absolute session lifetime to 30 days; without it, the current lifetime is 24 hours. There is currently no separate idle sign-out timer.
4. Use the account menu to sign out. Signing out invalidates the current account token version, so other active sessions may also need to sign in again.

A hard refresh reloads the page but preserves the browser's HttpOnly session cookie. To end access, use the app's sign-out action. If you suspect a shared or stolen session, ask an administrator to use password reset/change to invalidate old tokens.

## Explore devices

Open **Devices** to view device records available to your account. Select a device to inspect its details and available sensor or historical information. Some device inventory/status information can come from an external service; unavailable upstream data may cause a temporary error or stale display. Use the page's refresh control if available and report recurring issues with the time and device serial number.

Administrators can create, edit, delete, and associate devices where those actions are available. Verify serial number, device type, assignment, and location before saving changes.

## Review tanks and volume

Open **Tanks** to inspect tank records. Tank volumes are derived from sensor readings and the configured tank geometry/material settings. Check that dimensions, shape, orientation, sensor assignment, and units are correct before relying on calculated volume. A missing or unsupported sensor/shape may result in unavailable or lower-quality calculations.

Use a tank detail view to review its readings/history. Contact an administrator for changes to tank configuration or device associations if the corresponding controls are unavailable.

## Review alerts

Open **Alerts** to review active and historical alert records. Alert thresholds can be managed from the threshold controls by an administrator. Confirm the parameter, units, warning threshold, and critical threshold with the operations owner before changing them. A screen alert is informational; follow the organization's operational response procedure.

## Account and access help

- **Forgot password:** use the reset link on the sign-in page. Delivery requires the platform email service to be configured.
- **Access denied:** a signed-in account can still lack permission. Ask an administrator to confirm the role and assignment; refreshing repeatedly will not grant access.
- **Session expired:** sign in again. Changing the password, resetting it, or signing out may invalidate existing sessions.
- **Live update notice:** transient reconnects are retried automatically. A persistent notice means live updates may be delayed; refresh the relevant data view or contact support if it continues.

## Report a problem

Send support the page, approximate time and timezone, a short description of what you expected, what happened, and the device/tank identifier if relevant. Do not send passwords, reset links, session cookies, or private sensor data in screenshots.
