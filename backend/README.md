# Backend and dashboard (local development)

Node.js API and the dashboard (Leaflet + Chart.js) over a local PostgreSQL database. No Docker.

## One-time setup

Requires Node.js and an installed PostgreSQL (the scripts use the binaries in `C:\Program Files\PostgreSQL\18\bin`).

```powershell
cd backend
npm install
..\db\local_pg.ps1 init      # creates a separate project cluster on 127.0.0.1:5433
node seed.js                 # creates the tables and loads the Gelugor demo data
```

The project cluster's data is in `%LOCALAPPDATA%\ovitrap-pg` (outside OneDrive). It is separate from the
PostgreSQL service already installed on port 5432, which is not touched. The password `ovitrap_dev` is for
local development only.

## Every session

```powershell
..\db\local_pg.ps1 start
node src/server.js           # API, and the built dashboard at http://localhost:3000
node simulate.js             # optional, in a second terminal: adds live readings every 60 s
```

The dashboard is in `frontend/` (React). Build it once with `npm run build` there, or use `npm run dev` while
changing it. See `frontend/README.md`.

`node seed.js` resets the database to the demo data at any time. Stop the database with `..\db\local_pg.ps1 stop`.

## What the seed contains (all simulated)

- Gelugor boundary (OpenStreetMap relation 11203703) and 23 cells of 400 m.
- 14 traps from `sim/gelugor_traps.json`. T10 is the real trap; it carries mock data until the sensors report.
- 30 days of readings every 15 minutes (DHT11-style whole numbers for air and humidity, DS18B20-style water temperature).
- Egg checks every 2 days, rising for the higher-risk traps.
- T14 stops reporting 4 hours before seeding, to show the offline state.
- Placement advisor suggestions from `sim/gelugor_suggestions.json`.

## API

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | database check |
| GET | `/api/overview` | region layer: zone, cells, traps with level and status, summary, suggestions |
| GET | `/api/history?days=30` | each trap's level and egg count at the end of every day, plus cell and zone status (replay slider) |
| GET | `/api/alerts` | latest 50 alerts |
| GET | `/api/traps/:id` | detail layer: latest reading, risk level with reasons, egg checks, daily summary, analysis |
| GET | `/api/traps/:id/series?range=24h\|7d\|30d` | climate series (raw for 24 h, hourly averages otherwise) |
| POST | `/api/traps/:id/egg-counts` | body `{"count": 12, "note": "optional"}`, saves a manual count |

Risk thresholds are in `src/config.js`. Tests: `npm test`.
