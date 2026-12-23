# Dashboard (React)

React 19 + Vite, Mantine 9 (interface), react-leaflet 5 (map), Recharts 3 (charts). Plain JavaScript.
It reads the backend API (`backend/`), which must be running on port 3000.

## Run

```powershell
cd frontend
npm install          # once
npm run dev          # development, with live reload: http://localhost:5173 (forwards /api to port 3000)
npm run build        # production build to frontend/dist, served by the backend at http://localhost:3000
```

## Layout

| File | What it shows |
|---|---|
| `src/App.jsx` | Header, data loading (refreshes every 30 s), switching between the region and detail layers (`#/` and `#/trap/T01`) |
| `src/components/Headline.jsx` | One-sentence zone summary: status, the high-alert areas, the trap driving it, change in a week |
| `src/components/StatCards.jsx` | Summary cards with 7-day changes and a 30-day sparkline |
| `src/components/RegionMap.jsx` | Gelugor map: cells by status, markers by level (size = eggs, pulse = level 3), popups, advisor overlay |
| `src/components/ReplayBar.jsx` | Slider and play button to replay the last 30 days on the map |
| `src/components/SidePanel.jsx` | Tabs: Areas, Traps, Alerts, Advisor |
| `src/components/TrapDetail.jsx` | Detail layer: cards, mini-map, egg checks with threshold bands, climate, daily range, reasons, egg-count form |
| `src/lib.js` | Level colours and names, API helper, date formatting |

Map tiles are the standard OpenStreetMap tiles, greyed with CSS (`.basemap-muted` in `src/styles.css`).
They need internet and are meant for light use, which a demo is.
