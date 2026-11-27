# bonaa IoT platform — stakeholder brief

**Document status:** implementation-based overview; not a service-level commitment.  
**Reviewed:** 27 November 2026.

## What the platform does

bonaa is a multi-sensor IoT monitoring and operations web application. It helps teams organize connected devices, inspect telemetry and status, review alerts and analytics, and view assets in field context. Tank and calculated-volume monitoring is one supported workflow within the broader platform. The system combines a browser dashboard with a Node.js API and MongoDB persistence, and includes administrator, technician, and user roles.

## Current capabilities

- Device inventory, device status, location context, and device detail views.
- Sensor readings and historical/analytic views for supported device types, including environmental and level sensors.
- Alerts and threshold configuration for supported sensor parameters.
- Tank configuration, device-to-tank association, calculated volume, and volume history.
- User profile, account administration, password recovery, and password changes.
- Public blog pages and administrator blog management.
- Live browser updates through WebSockets, with REST APIs for data retrieval.

Feature availability depends on the connected data source, account role, configuration, and current service health. A UI page alone does not guarantee the related backend operation is enabled in the deployed environment.

## Intended users

| Audience | Typical need |
| --- | --- |
| Operations user | Review assigned devices, tank readings, and alerts |
| Technician | Inspect device/tank information and support field operations |
| Administrator | Manage users, devices, tanks, thresholds, and platform content |
| Engineering/operations | Deploy, monitor, diagnose, and maintain the services |

Exact access is enforced by backend route middleware and controller-level checks. See [route reference](route-reference.md); do not treat this summary as an authorization specification.

## System context

The browser loads the React app from the frontend host. It calls a separate API host over HTTPS and opens a secure WebSocket for live events. The API reads/writes MongoDB and may use an email API for account recovery. See the [architecture page](architecture.md).

## Current deployment and constraints

The intended demo arrangement is a Render Static Site for the frontend, a Render Web Service for the backend, MongoDB Atlas, and an HTTPS email provider. The actual Render environment values, resource plan, database backup policy, and service state were not verifiable from this source checkout.

Render free services can cold-start and are not an availability commitment. The implementation has no idle-session timeout, and automated backend test coverage is currently absent. Therefore the service should be treated as a demo or controlled pilot, not as the sole system for safety-critical or time-sensitive decisions.

## Readiness statement

The codebase provides a working MVP feature base, but this review does not establish production readiness. Before broad or critical use, the owner should fund and verify automated security/functional tests, database backup and restore, monitoring/alerting, incident ownership, session idle policy, route authorization coverage, and measured capacity. See [security and readiness](security-and-readiness.md) for the engineering recommendations.

## Decisions stakeholders should confirm

- Which real-world decisions may rely on displayed sensor and volume values?
- What freshness/accuracy is acceptable, and what should users see when data is stale or estimated?
- Who owns device installation, alert response, account provisioning, and after-hours support?
- What availability, retention, privacy, and recovery objectives apply?
- Is the planned pilot using a non-critical dataset and a documented fallback process?
