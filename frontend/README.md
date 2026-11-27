# bonaa web application

This directory contains the React client for the bonaa multi-sensor IoT monitoring and operations platform. The client provides fleet/device views, telemetry and analytics screens, alerts, map context, tank/volume workflows, account pages, and public blog pages. Tank monitoring is one feature area within the broader sensor operations workspace.

For the complete product, architecture, API, deployment, and security documentation, see the [repository documentation index](../docs/README.md) and [root README](../README.md).

## Local setup

Copy `.env.example` to `.env` and set `REACT_APP_BASE_URL` to the backend origin without `/api`. The backend defaults to `http://localhost:5000`; use the port configured in `server/.env` if it differs. Start the client with `npm start` (development port 3002). Restart the dev server after changing frontend environment variables because Create React App embeds them during startup/build.
