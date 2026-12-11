# Project Polis — Global Civic Dispatch & Command

**A full-stack, 3-column civic command center featuring an interactive 3D Earth Globe, polar bearing radar, live GPS & minute-by-minute ETA tracking, Kanban accountability, and JWT Admin RBAC.**

Project Polis pairs a **MapLibre GL 3D Earth Globe** (smoothly zooming from global space view down to street-level navigation anywhere on Earth) with a live polar bearing radar, an interactive dispatch feed, and a drag-and-drop Kanban board—backed by **Node.js, Express, SQLite, and JWT authentication**.

---

## Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Admin Authentication & RBAC](#admin-authentication--rbac)
- [API Reference](#api-reference)
- [Data Model & Spatial Math](#data-model--spatial-math)
- [Legacy Standalone Version](#legacy-standalone-version)

---

## Features

### 1. Minimal Editorial Global Map & Slide-Over Drawers (`public/`)
- **Editorial Light Palette**: Soft Alabaster White (`#FAF9F6`) background, Warm Sand Beige (`#F2EFE9`) floating controls and drawers, Stone (`#E2DDD5`) borders, Charcoal Ink (`#1C1B18`) primary text, Muted Taupe (`#6E6A63`) labels, and Civic Slate Blue (`#2B5B84`) accents.
- **Slim Top Navigation Bar**: Live ticking system clock, mode badge (`PUBLIC READ-ONLY` / `ADMIN MODE ACTIVE`), view switch (**Map View** / **Kanban Board**), `+ New Incident`, Admin login/logout, and live active/resolved counters.
- **Full-Screen 3D Globe & Street Map (MapLibre GL + CARTO)**:
  - **Street (Light) Default**: Opens on CARTO's light Voyager vector style (`Street` / `Dark` / `Sat` switcher) with 3D globe projection at world zoom (`🌍 Globe`) and street-level zoom anywhere on Earth (`🏢 HQ` or clicking any incident).
  - **Global Search & Reverse Geocoding**: Search any city, landmark, or street worldwide via OpenStreetMap Nominatim (`Fly`), or toggle **`+ Drop Pin`** to click anywhere on Earth and auto-resolve the address.
  - **Live GPS (`📍 My GPS`)**: Tracks your real-time browser GPS location (`navigator.geolocation.watchPosition`) with a live indicator, updating bearings and distances relative to your position.
  - **Live Dispatch Callout & Moving Route Unit**: Bottom-center telemetry callout (`DIRECTION`, `RAISED`, `ETA`, `STATUS`) with progress bar, dashed GeoJSON route line, and animated `🚐` response unit for `In Progress` dispatches.
- **Left Slide-Over Drawer (`📡 Radar & Telemetry`)**: Smooth Warm Beige drawer containing the polar SVG radar (`5 km` / `Globe` toggle), bearing ray to the active incident, and live **AVG RESOLUTION**, **ACTIVE DISPATCHES**, and **RESOLVED INCIDENTS** counters.
- **Right Slide-Over Drawer (`📋 Dispatch Feed`)**: Smooth Warm Beige drawer with status filter tabs (`All`, `Pending`, `In Progress`, `Resolved`), spacious cards (`16px` gap, `20px` padding), public `▲` upvotes, and Admin-only inline **`Edit Details`**, **`Set ETA`**, **`Mark Resolved` / `Reopen`**, and one-click symbol strip (`🚨`, `🚧`, `⚡`, `💧`, `🗑️`, `🔥`, `🌳`, `✅`).

### 2. Kanban Board View
- Three drag-and-drop columns (**Pending / New**, **In Progress**, **Resolved**) sorted by descending community upvotes; clicking a card flies to its location on the 3D Globe.

### 3. Role-Based Access Control (Public vs. Admin)
- **Public Users**: Can explore the 3D globe, radar, feed, and Kanban board; raise new incidents (`+ New Incident / Dispatch` or `+ Drop Pin`); and upvote priorities.
- **Authenticated Admins (JWT)**: Can edit incident metadata, change symbols, schedule ETAs, drag Kanban cards across statuses, mark incidents resolved (automatically locking `resolved_at` and resolution duration), and delete records.

---

## Project Structure

```text
project-polis-/
├── package.json         # Dependencies (express, sqlite3, jsonwebtoken, cors) & start script
├── server.js            # Express API server, SQLite initialization/seeding, & JWT auth
├── polis.db             # Auto-generated SQLite database (created on first server run)
├── public/
│   ├── index.html       # 3-column Global Command & Kanban dashboard + modals
│   ├── styles.css       # Dark command-center UI, polar radar, & MapLibre styling
│   └── script.js        # MapLibre 3D Globe, live GPS, Nominatim geocoding, radar & API client
├── index.html           # Legacy standalone localStorage CivicMap (kept for reference)
├── script.js            # Legacy placeholder
├── styles.css           # Legacy placeholder
└── README.md            # Project documentation
```

---

## Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended; verified on Node v24)

### Run Locally
1. Clone the repository and enter the directory:
   ```bash
   git clone https://github.com/heetgohil22-bit/project-polis-.git
   cd project-polis-
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the full-stack server:
   ```bash
   npm start
   ```
4. Open **`http://localhost:3000`** in your browser and click **Initialize Global Command**.

> On first launch, `server.js` automatically creates `polis.db` and seeds 8 sample incidents spanning Mumbai HQ, London, New York, Tokyo, Dubai, and Sydney.

---

## Admin Authentication & RBAC

Click **🔒 ADMIN LOGIN** in the top-right header to unlock Admin controls:

| Setting | Default Value | Environment Variable |
| --- | --- | --- |
| Username | `heetg34` | `ADMIN_USERNAME` |
| Password | `pass123` | `ADMIN_PASSWORD` |
| JWT Secret | `super_secret_polis_key_998877` | `JWT_SECRET` |
| Server Port | `3000` | `PORT` |

If an invalid username or password is entered, `/api/admin/login` returns HTTP `401` with `"The provided username or password is wrong."` Override defaults via environment variables before deploying in production.

---

## API Reference

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/admin/login` | Public | Authenticates admin credentials and returns a JWT (`{ token, username }`). |
| `GET` | `/api/admin/verify` | Admin (JWT) | Validates the current `Authorization: Bearer <token>` header. |
| `GET` | `/api/complaints` | Public | Lists all complaints ordered newest-first. |
| `POST` | `/api/complaints` | Public | Creates a new incident (`status: 'new'`, stamps `raised_at`, stores `lat`/`lng` & synced `x`/`y`). |
| `POST` | `/api/complaints/:id/upvote` | Public | Increments community `upvotes` by 1 and returns the updated record. |
| `PUT` | `/api/complaints/:id` | Admin (JWT) | Updates title, location, description, category, symbol, status, ETA, or resources; stamps `resolved_at` when resolved. |
| `DELETE` | `/api/complaints/:id` | Admin (JWT) | Permanently deletes an incident. |

---

## Legacy Standalone Version

The root [`index.html`](index.html) preserves the original single-file, browser-only (`localStorage`) CivicMap prototype as a standalone backup alongside the full-stack application in [`public/`](public/).
