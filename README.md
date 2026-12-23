# Smart Ovitrap (CPC357)

IoT ovitrap that reports air temperature, humidity and water temperature, counts eggs from a photo of the
paddle, and shows risk levels for Gelugor, Penang, on a web dashboard. Most data in this repository is
simulated for the demo. The project plan is in `docs/project_plan.md`.

## Folders

| Folder | Contents |
|---|---|
| `backend/` | Node.js API (Express) over PostgreSQL, seed and live-simulation scripts, risk rules and tests |
| `frontend/` | React dashboard (Vite, Mantine, react-leaflet, Recharts) |
| `db/` | Database schema and the local PostgreSQL helper for Windows |
| `geo/` | Gelugor boundary from OpenStreetMap |
| `sim/` | Gelugor cells, seeded trap positions and placement-advisor suggestions, plus the script that makes them |
| `ml/` | Egg counter (OpenCV) and its evaluation |
| `hardware/` | CAD scripts, Tinkercad and IoT prompts |
| `docs/` | Project plan and design images |
| `ref/` | Proposal draft and reference article |

## Set up on a new computer

### 1. Install the tools

| Tool | Version | Needed for |
|---|---|---|
| [Git](https://git-scm.com/downloads) | any recent | getting the code |
| [Node.js](https://nodejs.org/) | 22 LTS or newer (developed on 24) | backend and dashboard |
| [PostgreSQL](https://www.postgresql.org/download/) | 14 or newer (developed on 18) | database. During installation you may skip pgAdmin and Stack Builder; PostGIS is not needed |
| [Python](https://www.python.org/downloads/) | 3.13 | only for `ml/`, `sim/` and `hardware/cad/` |

### 2. Get the code

```powershell
git clone <repository URL>
cd cpc357_ovitrap
```

### 3. Database

**Windows.** This creates a separate database server for the project on port 5433. It does not touch the
PostgreSQL service the installer set up, and it needs no admin rights.

```powershell
powershell -ExecutionPolicy Bypass -File .\db\local_pg.ps1 init
```

After a restart, run the same script with `start` instead of `init`.

**macOS or Linux.** Use your own PostgreSQL. Create a role and a database, then tell the backend where they are:

```bash
psql -U postgres -c "CREATE ROLE ovitrap LOGIN PASSWORD 'ovitrap_dev';" -c "CREATE DATABASE ovitrap OWNER ovitrap;"
export DATABASE_URL=postgres://ovitrap:ovitrap_dev@127.0.0.1:5432/ovitrap
```

`ovitrap_dev` is a local development password. Do not use it on a server.

### 4. Backend and demo data

```powershell
cd backend
npm install
node seed.js          # creates the tables and loads 30 days of simulated Gelugor data
npm test              # 11 tests for the risk rules
```

`node seed.js` resets the database to the demo data whenever you need a clean start.

### 5. Dashboard

```powershell
cd ..\frontend
npm install
npm run build
```

### 6. Run it

```powershell
cd ..\backend
node src/server.js    # open http://localhost:3000
node simulate.js      # optional, second terminal: a new reading per trap every 60 s
```

To work on the dashboard with live reload, keep the backend running and run `npm run dev` in `frontend/`,
then open http://localhost:5173.

### 7. Python tools (optional)

```powershell
py -3.13 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

The egg counter is evaluated on the public datasets below, which are not in the repository because of their
size. Download them into these folders:

| Folder | Dataset | Source |
|---|---|---|
| `data-2/` | Ovitrap sticks pictures and observed egg counts (Córdoba, Argentina), 300 images | [zenodo.org/records/6962536](https://zenodo.org/records/6962536): download `observed_egg_counts.csv` and unzip `ovitrap_sample_pics.zip` |
| `data/` | Mosqlimate Aedes aegypti Egg Image Data Set (Brazil) | [data.mendeley.com/datasets/jd5txz2f7d/1](https://data.mendeley.com/datasets/jd5txz2f7d/1): put `data.csv` and the `images/` folder here |

Then `python ml/egg_counter.py evaluate`. The CAD scripts have their own `hardware/cad/requirements.txt`.

## Telegram alerts

1. Copy `backend/.env.example` to `backend/.env` and fill in `TELEGRAM_BOT_TOKEN` and `TELEGRAM_JOIN_CODE`.
   Get the token and code from the team privately (never through Git or a group chat), or create your own test
   bot with @BotFather.
2. Start the backend. The log shows `Telegram: @<bot> is sending alerts and reading commands.`
3. In Telegram, open the bot and send `/start <join code>`, then choose an area.
4. Test: enter 60 eggs for T10 on the dashboard. A message arrives within a few seconds.

Only one running copy can read bot messages for a token. Set `TELEGRAM_POLLING=false` on every other computer
that uses the same token. Without a token, alerts are still saved and shown in the dashboard's Alerts tab.

Some company and campus networks block Telegram or inspect HTTPS. If the log shows a certificate error such as
`UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, start the backend with `node --use-system-ca src/server.js` so Node trusts
the Windows certificate store. If Telegram is blocked outright, run the backend on another network or device.

## Common problems

| Problem | Fix |
|---|---|
| `PostgreSQL not found` | Install PostgreSQL, or set `PG_BIN` to its `bin` folder, for example `$env:PG_BIN='C:\Program Files\PostgreSQL\17\bin'` |
| `Seed failed: password authentication failed` | The backend is reaching a different PostgreSQL. Check that the project server is running (`local_pg.ps1 status`) or set `DATABASE_URL` |
| Port 3000 or 5433 already in use | Set `PORT=3001` for the backend. For the database, change `$port` in `db/local_pg.ps1` and set `DATABASE_URL` to match |
| Dashboard shows "Could not load data" | The backend is not running, or the database is stopped |
| Blank page at http://localhost:3000 | Run `npm run build` in `frontend/` |
| Map is grey with no streets | No internet. The map tiles come from OpenStreetMap |

## Data and licences

Map data © OpenStreetMap contributors (ODbL). All trap positions, readings and egg counts in the seed are simulated.
