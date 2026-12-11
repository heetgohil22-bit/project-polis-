# Project Polis — CivicMap

**A dual-mode civic interface for spatial reporting and accountability — syncing geography with status.**

Project Polis (`CivicMap`) is a zero-dependency, browser-based civic issue tracker that pairs an interactive vector locality map with a live Kanban accountability board. Citizens and operators can drop pins directly onto city zones, inspect and upvote reports, attach resource links, and drag issues across resolution stages while all metrics and views stay synchronized in real time.

---

## Table of Contents

- [Features](#features)
- [Getting Started](#getting-started)
- [Usage Guide](#usage-guide)
- [Architecture & Data Model](#architecture--data-model)
- [Project Structure](#project-structure)
- [Customization](#customization)
- [Known Notes](#known-notes)

---

## Features

### 1. Dual-Mode Interface (Map + Kanban)
- **Map View**: Interactive `800 × 500` SVG locality canvas partitioned into four zones (**North Zone**, **South Zone**, **East Zone**, and **Market Zone**) with 38 city blocks.
  - **Pan & Zoom**: Click and drag to pan across the canvas; scroll with the mouse wheel for cursor-centered zooming (`0.3×` to `5×`).
  - **Live Minimap**: Bottom-left overview showing all city blocks, color-coded issue markers, and the active viewport rectangle.
  - **Pin Drop Mode**: Toggle **+ Drop pin** to place a crosshair anywhere on the map and report an issue at exact `(x, y)` coordinates.
  - **Visual Pin Encoding**: Teardrop pins colored by category with an inner status indicator dot (`New`, `In progress`, `Resolved`) and an inline `▲` upvote badge.
- **Kanban View**: Three-column workflow board (**New**, **In progress**, **Resolved**).
  - **Drag-and-Drop Status Updates**: Drag cards between columns to immediately update issue status and recalculate completion metrics.
  - **Priority Sorting**: Cards within each column automatically sort by descending community upvotes.
  - **Cross-View Navigation**: Clicking any Kanban card switches to **Map View** and opens that issue's inspector panel.

### 2. Issue Inspector Side Panel
Clicking any map pin (or Kanban card) opens the slide-out inspector panel to:
- Edit the issue **Title** and **Description / Notes**.
- Reassign **Category** (`Infrastructure`, `Sanitation`, `Safety`, `Greenery`).
- Transition **Status** (`New`, `In progress`, `Resolved`).
- Increment **community upvotes** (`▲ Upvote`).
- Attach or remove **Resources & Links** (URLs or reference notes).

### 3. Real-Time Civic Telemetry
The top toolbar and floating completion badge dynamically compute and display:
- **Issues**: Total reported issues.
- **Resolved**: Percentage of issues marked `Resolved` (mirrored in the map's progress bar pill).
- **Top Category**: Category with the highest volume of reports.
- **Hot Zone**: Zone (`North`, `South`, `East`, or `Market`) containing the most reported issues.

### 4. Client-Side Persistence & Seed Dataset
- Automatically persists state (`issues` and `nextId`) to `localStorage` under the key `civicmap_v2`.
- On first launch (when `localStorage` is empty), seeds **8 sample civic issues** across all four zones and categories so the interface is immediately explorable.

---

## Getting Started

Project Polis is a single-file static web application with **no build step, bundler, or backend dependencies**.

### Option 1: Open Directly in a Browser
1. Clone the repository:
   ```bash
   git clone https://github.com/heetgohil22-bit/project-polis-.git
   cd project-polis-
   ```
2. Open `index.html` directly in any modern browser (Chrome, Edge, Firefox, Safari).

### Option 2: Serve Locally
If you prefer serving over HTTP:

```bash
# Using Python
python -m http.server 8080

# Or using Node.js
npx serve .
```

Then visit `http://localhost:8080` (or the port printed by your server).

---

## Usage Guide

1. **Initialize**: Click **Initialize Locality Map** on the `PROJECT POLIS` splash overlay.
2. **Explore Issues**: Pan and zoom around the SVG map, or switch to **Kanban view** in the top toolbar to see issues grouped by status.
3. **Report a New Issue**:
   - Click **+ Drop pin** in the top-right corner of the map.
   - Click the target location on the map.
   - Fill in the **Title**, **Description**, and select a **Category**, then click **Submit issue**.
4. **Triage & Update**:
   - Click a pin on the map to edit its details, add resource links, upvote, or change its status in the side panel, then click **Save changes** for text edits.
   - Or switch to **Kanban view** and drag cards across **New** → **In progress** → **Resolved**.
5. **Reset Demo Data**: To restore the initial 8 seeded issues, clear `civicmap_v2` from your browser's `localStorage` (e.g., via DevTools Application/Storage tab or `localStorage.removeItem('civicmap_v2')` in the console) and reload the page.

---

## Architecture & Data Model

All markup, styling, and application logic currently reside in `index.html`.

### Issue Object Schema
Each issue stored in `state.issues` follows this structure:

```json
{
  "id": 1,
  "title": "Waterlogging near market",
  "desc": "Street floods every monsoon season. Affects 200+ vendors and commuters daily.",
  "category": "sanitation",
  "status": "new",
  "upvotes": 47,
  "x": 480,
  "y": 310,
  "resources": ["https://example.com/report/12"]
}
```

### Categories & Statuses
| Key | Label | Accent Color |
| --- | --- | --- |
| `infrastructure` | Infrastructure | `#185FA5` |
| `sanitation` | Sanitation | `#0F6E56` |
| `safety` | Safety | `#993C1D` |
| `greenery` | Greenery | `#3B6D11` |

| Status Key | Column / Chip Label |
| --- | --- |
| `new` | New |
| `inprogress` | In progress |
| `resolved` | Resolved |

---

## Project Structure

```text
project-polis-/
├── index.html   # Complete CivicMap application (HTML, CSS, SVG map, and JS logic)
├── script.js    # Empty placeholder file reserved for modular JS extraction
├── styles.css   # Empty placeholder file reserved for modular CSS extraction
└── README.md    # Project documentation
```

---

## Customization

All core configuration constants are defined at the top of the `<script>` block in `index.html`:
- **`CATS`**: Add, rename, or recolor issue categories.
- **`STATUS_META`**: Customize workflow statuses and badge colors.
- **`MAP_W`, `MAP_H`, `ZONES`, `BLOCKS`**: Adjust the SVG coordinate space, zone boundaries, or city block layout.
- **`seed()`**: Modify or remove the default sample civic issues.

---

## Known Notes

- **Single-File Setup**: `styles.css` and `script.js` are currently 0-byte placeholders; `index.html` contains the active styles and scripts inline.
- **Browser-Only Storage**: Data is stored locally per browser via `localStorage` (`civicmap_v2`) with no remote sync or multi-user backend.
