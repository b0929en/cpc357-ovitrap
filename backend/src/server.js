const path = require('path');
const express = require('express');
const cfg = require('./config');
const { query, pool } = require('./db');
const risk = require('./risk');

const app = express();
app.use(express.json({ limit: '100kb' }));

// React dashboard (built with `npm run build` in frontend/). During development, Vite serves it instead.
app.use(express.static(path.join(__dirname, '..', '..', 'frontend', 'dist')));

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
});

const offlineAfterMs = cfg.reportIntervalMin * cfg.offlineAfterReports * 60e3;

async function loadChecks(trapId = null, days = 60) {
  const r = await query(
    `SELECT trap_id, ts, count, source FROM egg_counts
      WHERE ts > now() - ($1 || ' days')::interval AND ($2::text IS NULL OR trap_id = $2)
      ORDER BY trap_id, ts`, [String(days), trapId]);
  const by = {};
  for (const row of r.rows) (by[row.trap_id] = by[row.trap_id] || []).push({ ts: row.ts.toISOString(), count: row.count, source: row.source });
  return by;
}

// Calendar day in Malaysia time (UTC+8), as YYYY-MM-DD
const myDay = (d) => new Date(new Date(d).getTime() + 8 * 3600e3).toISOString().slice(0, 10);

/**
 * Risk level of every trap at the end of each of the last `days` days, plus cell and zone status.
 * A trap's level on a day is its level at the latest egg check on or before that day.
 */
function buildHistory(checksAll, trapRows, cellIds, days, now) {
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(myDay(now.getTime() - i * 864e5));
  const traps = {};
  const eggs = {};
  for (const t of trapRows) {
    const hist = risk.levelHistory(checksAll[t.trap_id] || [], now);
    traps[t.trap_id] = [];
    eggs[t.trap_id] = [];
    let j = -1;
    for (const d of dayList) {
      while (j + 1 < hist.length && myDay(hist[j + 1].ts) <= d) j++;
      traps[t.trap_id].push(j >= 0 ? hist[j].level : null);
      eggs[t.trap_id].push(j >= 0 ? hist[j].count : null);
    }
  }
  const cells = {};
  for (const id of cellIds) {
    const members = trapRows.filter((t) => t.cell_id === id).map((t) => t.trap_id);
    cells[id] = dayList.map((_, k) => risk.groupStatus(members.map((m) => traps[m][k])).status);
  }
  const zone = dayList.map((_, k) => risk.groupStatus(trapRows.map((t) => traps[t.trap_id][k])).status);
  return { days: dayList, traps, eggs, cells, zone };
}

app.get('/api/health', wrap(async (req, res) => {
  await query('SELECT 1');
  res.json({ ok: true, time: new Date().toISOString() });
}));

// Region layer: all traps, cells, zone summary and advisor suggestions
app.get('/api/overview', wrap(async (req, res) => {
  const now = new Date();
  const [trapsQ, cellsQ, zoneQ, sugQ] = await Promise.all([
    query(`SELECT t.trap_id, t.name, t.lat, t.lon, t.cell_id, t.is_real, t.simulated,
                  r.ts AS last_ts, r.air_c, r.rh, r.water_c, r.rssi
             FROM traps t
             LEFT JOIN LATERAL (SELECT * FROM readings WHERE trap_id = t.trap_id ORDER BY ts DESC LIMIT 1) r ON true
            ORDER BY t.trap_id`),
    query(`SELECT id, name, weight, target_traps, geometry FROM zones WHERE kind = 'cell' ORDER BY id`),
    query(`SELECT id, name, geometry FROM zones WHERE kind = 'zone' LIMIT 1`),
    query(`SELECT id, kind, trap_id, cell_id, lat, lon, reason, status FROM suggestions WHERE status = 'open' ORDER BY id`),
  ]);
  const checks = await loadChecks();
  // Index 0 of an 8-day history is the state 7 days ago, used for the "change in a week" figures
  const week = buildHistory(checks, trapsQ.rows, cellsQ.rows.map((c) => c.id), 8, now);

  const traps = trapsQ.rows.map((t) => {
    const c = checks[t.trap_id] || [];
    const cur = risk.currentLevel(c, now);
    const lastTs = t.last_ts ? t.last_ts.toISOString() : null;
    return {
      level_week_ago: week.traps[t.trap_id][0],
      eggs_prev: c.length > 1 ? c[c.length - 2].count : null,
      trap_id: t.trap_id, name: t.name, lat: t.lat, lon: t.lon, cell_id: t.cell_id,
      is_real: t.is_real, simulated: t.simulated,
      online: lastTs ? now - new Date(lastTs) <= offlineAfterMs : false,
      last_report: lastTs,
      air_c: t.air_c, rh: t.rh, water_c: t.water_c, rssi: t.rssi,
      level: cur ? cur.level : null,
      level_name: cur ? risk.LEVEL_NAMES[cur.level] : 'No data',
      egg_avg: cur ? Number(cur.avg.toFixed(1)) : null,
      last_eggs: c.length ? c[c.length - 1].count : null,
      last_check: c.length ? c[c.length - 1].ts : null,
    };
  });

  const cells = cellsQ.rows.map((cell) => {
    const inCell = traps.filter((t) => t.cell_id === cell.id);
    const st = risk.groupStatus(inCell.map((t) => t.level));
    return {
      id: cell.id, name: cell.name, weight: cell.weight, target_traps: cell.target_traps, geometry: cell.geometry,
      trap_count: inCell.length, status: st.status, status_label: st.label, max_level: st.maxLevel,
      eggs_latest: inCell.reduce((s, t) => s + (t.last_eggs || 0), 0),
    };
  });

  const zoneStatus = risk.groupStatus(traps.map((t) => t.level));
  const levelCounts = [0, 1, 2, 3].map((l) => traps.filter((t) => t.level === l).length);
  res.json({
    generated_at: now.toISOString(),
    zone: { id: zoneQ.rows[0].id, name: zoneQ.rows[0].name, geometry: zoneQ.rows[0].geometry, ...zoneStatus },
    summary: {
      traps: traps.length,
      online: traps.filter((t) => t.online).length,
      offline: traps.filter((t) => !t.online).length,
      level_counts: levelCounts,
      high_alert_cells: cells.filter((c) => c.status === 'high_alert').length,
      high_alert_cells_week_ago: cellsQ.rows.filter((c) => week.cells[c.id][0] === 'high_alert').length,
      at_risk: traps.filter((t) => t.level >= 2).length,
      at_risk_week_ago: traps.filter((t) => t.level_week_ago >= 2).length,
      eggs_latest_total: traps.reduce((s, t) => s + (t.last_eggs || 0), 0),
      eggs_prev_total: traps.reduce((s, t) => s + (t.eggs_prev || 0), 0),
      simulated_traps: traps.filter((t) => t.simulated).length,
    },
    level_names: risk.LEVEL_NAMES,
    traps, cells,
    suggestions: sugQ.rows,
  });
}));

// Day-by-day levels for the replay slider
app.get('/api/history', wrap(async (req, res) => {
  const days = Number(req.query.days || 30);
  if (!Number.isInteger(days) || days < 1 || days > 60) return res.status(400).json({ error: 'days must be a whole number from 1 to 60' });
  const [trapsQ, cellsQ] = await Promise.all([
    query(`SELECT trap_id, cell_id FROM traps ORDER BY trap_id`),
    query(`SELECT id FROM zones WHERE kind = 'cell' ORDER BY id`),
  ]);
  const checks = await loadChecks(null, days + 30);
  res.json(buildHistory(checks, trapsQ.rows, cellsQ.rows.map((c) => c.id), days, new Date()));
}));

app.get('/api/alerts', wrap(async (req, res) => {
  const r = await query(`SELECT id, created_at, kind, trap_id, cell_id, level, message, sent_at FROM alerts ORDER BY created_at DESC LIMIT 50`);
  res.json(r.rows);
}));

// Detail layer: one trap
app.get('/api/traps/:id', wrap(async (req, res) => {
  const now = new Date();
  const id = req.params.id;
  const tq = await query(`SELECT trap_id, name, lat, lon, cell_id, is_real, simulated FROM traps WHERE trap_id = $1`, [id]);
  if (!tq.rows.length) return res.status(404).json({ error: 'Trap not found' });
  const trap = tq.rows[0];
  const f = cfg.favourable;

  const [lastQ, dailyQ, h24Q, zoneQ, checksAll] = await Promise.all([
    query(`SELECT ts, air_c, rh, water_c, rssi FROM readings WHERE trap_id = $1 ORDER BY ts DESC LIMIT 1`, [id]),
    query(`SELECT to_char((ts AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day,
                  min(air_c) AS air_min, max(air_c) AS air_max, round(avg(air_c)::numeric, 1) AS air_avg,
                  round(avg(rh)::numeric, 1) AS rh_avg, round(avg(water_c)::numeric, 2) AS water_avg,
                  count(*) AS n,
                  count(*) FILTER (WHERE air_c BETWEEN $3 AND $4 AND rh > $5 AND water_c BETWEEN $6 AND $7) * $8 / 60.0 AS favourable_h
             FROM readings WHERE trap_id = $1 AND ts > now() - interval '30 days'
            GROUP BY 1 ORDER BY 1`,
      [id, cfg.timezone, f.airMin, f.airMax, f.rhMin, f.waterMin, f.waterMax, cfg.reportIntervalMin]),
    query(`SELECT count(*) AS n FROM readings WHERE trap_id = $1 AND ts > now() - interval '24 hours'`, [id]),
    query(`SELECT round(avg(air_c)::numeric, 1) AS air, round(avg(water_c)::numeric, 2) AS water
             FROM readings WHERE ts > now() - interval '7 days'`),
    loadChecks(null, 60),
  ]);

  const checks = checksAll[id] || [];
  const history = risk.levelHistory(checks, now);
  const cur = risk.currentLevel(checks, now);
  const daily = dailyQ.rows.map((d) => ({
    day: d.day, air_min: d.air_min, air_max: d.air_max, air_avg: Number(d.air_avg), rh_avg: Number(d.rh_avg),
    water_avg: Number(d.water_avg), favourable_h: Number(Number(d.favourable_h).toFixed(1)), reports: Number(d.n),
  }));
  const last7 = daily.slice(-7);
  const degreeDays = daily.reduce((s, d) => s + Math.max(0, d.water_avg - cfg.degreeDayBaseC), 0);
  const expected24 = (24 * 60) / cfg.reportIntervalMin;
  const lastRow = lastQ.rows[0];
  const lastTs = lastRow ? lastRow.ts.toISOString() : null;

  // Compare with the average of all traps
  const zoneLevels = Object.values(checksAll).map((c) => risk.currentLevel(c, now).avg);

  res.json({
    trap: { ...trap },
    latest: lastRow ? { ts: lastTs, air_c: lastRow.air_c, rh: lastRow.rh, water_c: lastRow.water_c, rssi: lastRow.rssi } : null,
    online: lastTs ? now - new Date(lastTs) <= offlineAfterMs : false,
    level: cur ? { level: cur.level, name: risk.LEVEL_NAMES[cur.level], reasons: cur.reasons, avg: Number(cur.avg.toFixed(1)) } : null,
    risk_history: history.map((h) => ({ ts: h.ts, count: h.count, level: h.level })),
    egg_checks: checks,
    daily,
    analysis: {
      favourable_h_avg_7d: last7.length ? Number((last7.reduce((s, d) => s + d.favourable_h, 0) / last7.length).toFixed(1)) : null,
      degree_days_30d: Number(degreeDays.toFixed(1)),
      degree_day_base_c: cfg.degreeDayBaseC,
      completeness_24h: Number(Math.min(1, Number(h24Q.rows[0].n) / expected24).toFixed(2)),
      zone_avg_air_7d: Number(zoneQ.rows[0].air),
      zone_avg_water_7d: Number(zoneQ.rows[0].water),
      zone_avg_egg_level: zoneLevels.length ? Number((zoneLevels.reduce((a, b) => a + b, 0) / zoneLevels.length).toFixed(1)) : null,
    },
  });
}));

// Climate series for the charts
app.get('/api/traps/:id/series', wrap(async (req, res) => {
  const range = { '24h': ['24 hours', null], '7d': ['7 days', 'hour'], '30d': ['30 days', 'hour'] }[req.query.range || '24h'];
  if (!range) return res.status(400).json({ error: 'range must be 24h, 7d or 30d' });
  const [interval, bucket] = range;
  const sql = bucket
    ? `SELECT date_trunc('hour', ts) AS t, round(avg(air_c)::numeric, 1) AS air_c, round(avg(rh)::numeric, 1) AS rh, round(avg(water_c)::numeric, 2) AS water_c
         FROM readings WHERE trap_id = $1 AND ts > now() - interval '${interval}' GROUP BY 1 ORDER BY 1`
    : `SELECT ts AS t, air_c, rh, water_c FROM readings WHERE trap_id = $1 AND ts > now() - interval '${interval}' ORDER BY ts`;
  const r = await query(sql, [req.params.id]);
  res.json(r.rows.map((x) => ({ t: x.t.toISOString(), air_c: Number(x.air_c), rh: Number(x.rh), water_c: Number(x.water_c) })));
}));

// Manual egg count (used by the dashboard form; the photo counter will post here too)
app.post('/api/traps/:id/egg-counts', wrap(async (req, res) => {
  const { count, note } = req.body || {};
  if (!Number.isInteger(count) || count < 0 || count > 100000) {
    return res.status(400).json({ error: 'count must be a whole number from 0 to 100000' });
  }
  if (note != null && (typeof note !== 'string' || note.length > 200)) {
    return res.status(400).json({ error: 'note must be text of up to 200 characters' });
  }
  const t = await query(`SELECT 1 FROM traps WHERE trap_id = $1`, [req.params.id]);
  if (!t.rows.length) return res.status(404).json({ error: 'Trap not found' });
  const r = await query(
    `INSERT INTO egg_counts (trap_id, ts, count, source, note, simulated) VALUES ($1, now(), $2, 'manual', $3, false) RETURNING id, ts`,
    [req.params.id, count, note || null]);
  res.status(201).json({ id: r.rows[0].id, ts: r.rows[0].ts });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

if (require.main === module) {
  const server = app.listen(cfg.port, '127.0.0.1', () => console.log(`Ovitrap dashboard: http://localhost:${cfg.port}`));
  process.on('SIGINT', () => { server.close(); pool.end().then(() => process.exit(0)); });
}

module.exports = app;
