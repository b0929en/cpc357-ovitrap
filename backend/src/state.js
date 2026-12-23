// Current and past risk state, shared by the API and the alert checker.
const cfg = require('./config');
const { query } = require('./db');
const risk = require('./risk');

const offlineAfterMs = cfg.reportIntervalMin * cfg.offlineAfterReports * 60e3;

/** Egg checks of the last `days` days, grouped by trap and ordered by time. */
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

/** Level, online status and latest eggs of every trap, and the status of every cell, right now. */
async function currentState(now = new Date()) {
  const [trapsQ, cellsQ] = await Promise.all([
    query(`SELECT t.trap_id, t.name, t.cell_id,
                  (SELECT max(ts) FROM readings r WHERE r.trap_id = t.trap_id) AS last_ts
             FROM traps t ORDER BY t.trap_id`),
    query(`SELECT id FROM zones WHERE kind = 'cell' ORDER BY id`),
  ]);
  const checks = await loadChecks();
  const traps = trapsQ.rows.map((t) => {
    const c = checks[t.trap_id] || [];
    const cur = risk.currentLevel(c, now);
    return {
      trap_id: t.trap_id, name: t.name, cell_id: t.cell_id,
      level: cur ? cur.level : null,
      last_eggs: c.length ? c[c.length - 1].count : null,
      prev_eggs: c.length > 1 ? c[c.length - 2].count : null,
      online: t.last_ts ? now - t.last_ts <= offlineAfterMs : false,
      last_ts: t.last_ts ? t.last_ts.toISOString() : null,
    };
  });
  const cells = cellsQ.rows.map((c) => {
    const members = traps.filter((t) => t.cell_id === c.id);
    return { id: c.id, status: risk.groupStatus(members.map((t) => t.level)).status, traps: members.map((t) => t.trap_id) };
  });
  return { traps, cells, zone: risk.groupStatus(traps.map((t) => t.level)) };
}

module.exports = { loadChecks, buildHistory, currentState, offlineAfterMs, myDay };
