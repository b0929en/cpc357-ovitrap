// Drops and recreates all tables, then seeds the Gelugor demo with mock data.
//   node seed.js
// Every seeded row is marked simulated = true. Trap T-real (the real trap) gets mock history too,
// until real data replaces it. Seeds are fixed, so every run gives the same data.
const fs = require('fs');
const path = require('path');
const { pool } = require('./src/db');
const { mulberry32, sample, poisson } = require('./src/weather');
const turfPip = require('@turf/boolean-point-in-polygon');
const pointInPolygon = turfPip.default || turfPip;

const ROOT = path.join(__dirname, '..');
const DAYS = 30;
const STEP_MIN = 15;
const OFFLINE_TRAP = process.env.OFFLINE_TRAP || 'T14';   // shows the offline state on the dashboard
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

// Mean eggs per check by seed risk level. frac goes from 0 (30 days ago) to 1 (today), so the busier
// traps start quiet and build up, and the 30-day replay shows risk rising before the alert.
function eggMean(level, frac) {
  return [0.25, 0.5 + 4 * frac, 1 + 30 * frac ** 1.3, 2 + 100 * frac ** 1.6][level];
}

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Telegram registrations are kept across reseeds, so the team does not have to /start again.
    const keptUsers = await client.query(`SELECT to_regclass('telegram_users') IS NOT NULL AS exists`);
    const users = keptUsers.rows[0].exists
      ? (await client.query(`SELECT chat_id, name, active, created_at FROM telegram_users`)).rows : [];
    await client.query(`DROP TABLE IF EXISTS cell_state, trap_state, suggestions, telegram_users, alerts, egg_counts, readings, traps, zones CASCADE`);
    await client.query(fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8'));

    // Zones: Gelugor boundary (OpenStreetMap) and its cells
    const gel = readJson('geo/gelugor.geojson');
    await client.query(`INSERT INTO zones (id, kind, name, geometry) VALUES ('GELUGOR', 'zone', 'Gelugor', $1)`,
      [JSON.stringify(gel.geometry)]);
    const cells = readJson('sim/gelugor_cells.geojson').features;
    for (const f of cells) {
      await client.query(`INSERT INTO zones (id, kind, name, weight, target_traps, geometry) VALUES ($1, 'cell', $2, $3, $4, $5)`,
        [f.properties.id, `Cell ${f.properties.id}`, f.properties.weight, f.properties.target_traps, JSON.stringify(f.geometry)]);
    }

    // Traps, with the cell found by point in polygon
    const traps = readJson('sim/gelugor_traps.json');
    for (const t of traps) {
      const pt = { type: 'Feature', geometry: { type: 'Point', coordinates: [t.lon, t.lat] } };
      const cell = cells.find((c) => pointInPolygon(pt, c));
      t.cell_id = cell ? cell.properties.id : null;
      await client.query(
        `INSERT INTO traps (trap_id, name, lat, lon, cell_id, is_real, simulated) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [t.trap_id, t.name, t.lat, t.lon, t.cell_id, t.real, true]);
    }

    // Readings every 15 minutes for 30 days
    const now = new Date();
    const end = new Date(Math.floor(now.getTime() / (STEP_MIN * 60e3)) * STEP_MIN * 60e3);
    const start = new Date(end.getTime() - DAYS * 864e5);
    let total = 0;
    for (let ti = 0; ti < traps.length; ti++) {
      const t = traps[ti];
      const rand = mulberry32(1000 + ti);
      const bias = (rand() - 0.5) * 1.6;                       // each trap sits in a slightly different spot
      const lastTs = t.trap_id === OFFLINE_TRAP ? new Date(end.getTime() - 4 * 3600e3) : end;
      let water = null;
      const rows = { id: [], ts: [], air: [], rh: [], water: [], rssi: [] };
      for (let ts = start.getTime(); ts <= lastTs.getTime(); ts += STEP_MIN * 60e3) {
        const s = sample(new Date(ts), bias, water, rand);
        water = s.waterRaw;
        if (rand() < 0.015) continue;                          // a few missed reports
        rows.id.push(t.trap_id);
        rows.ts.push(new Date(ts).toISOString());
        rows.air.push(s.air_c);
        rows.rh.push(s.rh);
        rows.water.push(s.water_c);
        rows.rssi.push(Math.round(-62 - rand() * 14));
      }
      for (let i = 0; i < rows.id.length; i += 5000) {
        const sl = (a) => a.slice(i, i + 5000);
        await client.query(
          `INSERT INTO readings (trap_id, ts, air_c, rh, water_c, rssi, simulated)
           SELECT a, b::timestamptz, c, d, e, f, true FROM unnest($1::text[], $2::text[], $3::real[], $4::real[], $5::real[], $6::int[]) AS x(a,b,c,d,e,f)`,
          [sl(rows.id), sl(rows.ts), sl(rows.air), sl(rows.rh), sl(rows.water), sl(rows.rssi)]);
      }
      total += rows.id.length;
    }

    // Egg checks every 2 days at 08:00 Malaysia time (00:00 UTC), 15 checks
    const today0 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let eggRows = 0;
    for (let ti = 0; ti < traps.length; ti++) {
      const t = traps[ti];
      const rand = mulberry32(5000 + ti);
      for (let k = 14; k >= 0; k--) {
        const ts = new Date(today0.getTime() - 2 * k * 864e5);
        if (ts > now) continue;
        const count = poisson(eggMean(t.seed_risk_level, (14 - k) / 14), rand);
        await client.query(
          `INSERT INTO egg_counts (trap_id, ts, count, source, simulated) VALUES ($1,$2,$3,'seed',true)`,
          [t.trap_id, ts.toISOString(), count]);
        eggRows++;
      }
    }

    // Placement advisor suggestions
    const sug = readJson('sim/gelugor_suggestions.json');
    for (const a of sug.add) {
      await client.query(`INSERT INTO suggestions (kind, cell_id, lat, lon, reason) VALUES ('add',$1,$2,$3,$4)`,
        [a.cell, a.lat, a.lon, a.reason]);
    }
    for (const r of sug.remove) {
      const t = traps.find((x) => x.trap_id === r.trap);
      await client.query(`INSERT INTO suggestions (kind, trap_id, cell_id, lat, lon, reason) VALUES ('remove',$1,$2,$3,$4,$5)`,
        [r.trap, r.cell, t.lat, t.lon, r.reason]);
    }

    // Restore Telegram registrations. Areas are reset to "all of Gelugor", because cell IDs may change.
    for (const u of users) {
      await client.query(`INSERT INTO telegram_users (chat_id, name, area_id, active, created_at) VALUES ($1,$2,NULL,$3,$4)`,
        [u.chat_id, u.name, u.active, u.created_at]);
    }

    await client.query('COMMIT');
    console.log(`Seeded ${traps.length} traps, ${cells.length} cells, ${total} readings, ${eggRows} egg checks, ` +
      `${sug.add.length + sug.remove.length} suggestions. Offline demo trap: ${OFFLINE_TRAP}. ` +
      `Kept ${users.length} Telegram registration(s).`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
