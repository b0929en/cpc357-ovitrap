// Alert rules. Alerts fire on changes, compared with the last state stored in trap_state and cell_state:
//   level:  a trap rises to level 2 or 3, or drops back below 2 (all-clear)
//   online: a trap stops reporting, or starts again
//   cell:   an area enters high alert, or leaves it
// The same alert is not repeated within the cooldown, unless the level rises further.
const cfg = require('./config');
const { query, pool } = require('./db');
const { currentState } = require('./state');
const { LEVEL_NAMES } = require('./risk');
const telegram = require('./telegram');

const ICON = { 2: '\u{1F7E0}', 3: '\u{1F534}' };          // orange and red circles
const lvl = (l) => `level ${l} ${LEVEL_NAMES[l]}`;
const myTime = (iso) => new Date(iso).toLocaleString('en-GB', {
  timeZone: cfg.timezone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});
const link = (trapId) => (cfg.dashboardUrl ? `\n${cfg.dashboardUrl}/${trapId ? `#/trap/${trapId}` : ''}` : '');

/**
 * Pure rule step: compares the current state with the previous one.
 * prev: { traps: {id: {level, online}}, cells: {id: {status}} }   (missing entry = not seen yet)
 * recent: alerts within the cooldown, newest first: [{kind, topic, trap_id, cell_id, level}]
 * Returns the alerts to create (without recipients) and the new state rows.
 */
function planAlerts(state, prev, recent) {
  const out = [];
  const latest = (topic, key, id) => recent.find((a) => a.topic === topic && a[key] === id);

  for (const t of state.traps) {
    const p = prev.traps[t.trap_id];
    if (!p) continue;                                       // first time seen: record only
    const before = p.level ?? -1;
    const now = t.level ?? -1;

    if (now >= 2 && now > before) {
      const last = latest('level', 'trap_id', t.trap_id);
      if (!(last && last.kind === 'trap' && last.level >= now)) {
        const eggs = t.last_eggs != null ? ` ${t.last_eggs} eggs at the last check${t.prev_eggs != null ? ` (previous ${t.prev_eggs})` : ''}.` : '';
        out.push({
          kind: 'trap', topic: 'level', trap_id: t.trap_id, cell_id: t.cell_id, level: now,
          message: `${ICON[now]} ${t.name} is now at ${lvl(now)} (area ${t.cell_id}).${eggs}${link(t.trap_id)}`,
        });
      }
    } else if (before >= 2 && now < 2) {
      const last = latest('level', 'trap_id', t.trap_id);
      if (!(last && last.kind === 'clear')) {
        out.push({
          kind: 'clear', topic: 'level', trap_id: t.trap_id, cell_id: t.cell_id, level: t.level,
          message: `\u2705 ${t.name} is back to ${t.level == null ? 'no data' : lvl(t.level)} (area ${t.cell_id}).${link(t.trap_id)}`,
        });
      }
    }

    if (p.online && !t.online) {
      const last = latest('online', 'trap_id', t.trap_id);
      if (!(last && last.kind === 'offline')) {
        out.push({
          kind: 'offline', topic: 'online', trap_id: t.trap_id, cell_id: t.cell_id, level: null,
          message: `\u{1F4E1} ${t.name} has stopped reporting. Last report ${t.last_ts ? myTime(t.last_ts) : 'unknown'} (Malaysia time).${link(t.trap_id)}`,
        });
      }
    } else if (!p.online && t.online) {
      const last = latest('online', 'trap_id', t.trap_id);
      if (!(last && last.kind === 'clear')) {
        out.push({
          kind: 'clear', topic: 'online', trap_id: t.trap_id, cell_id: t.cell_id, level: null,
          message: `\u{1F4E1} ${t.name} is reporting again.${link(t.trap_id)}`,
        });
      }
    }
  }

  const byId = Object.fromEntries(state.traps.map((t) => [t.trap_id, t]));
  for (const c of state.cells) {
    const p = prev.cells[c.id];
    if (!p) continue;
    if (c.status === 'high_alert' && p.status !== 'high_alert') {
      const last = latest('cell', 'cell_id', c.id);
      if (!(last && last.kind === 'cell')) {
        const members = c.traps.map((id) => byId[id]).filter((t) => t.level != null)
          .sort((a, b) => b.level - a.level).map((t) => `${t.trap_id} ${lvl(t.level)}`).join(', ');
        out.push({
          kind: 'cell', topic: 'cell', trap_id: null, cell_id: c.id, level: 3,
          message: `\u{1F6A8} Area ${c.id} in Gelugor is on high alert. Traps: ${members}.${link(null)}`,
        });
      }
    } else if (p.status === 'high_alert' && c.status !== 'high_alert') {
      const last = latest('cell', 'cell_id', c.id);
      if (!(last && last.kind === 'clear')) {
        out.push({
          kind: 'clear', topic: 'cell', trap_id: null, cell_id: c.id, level: null,
          message: `\u2705 Area ${c.id} in Gelugor is no longer on high alert.${link(null)}`,
        });
      }
    }
  }
  return out;
}

async function recipientsFor(cellId) {
  const r = await query(
    `SELECT chat_id FROM telegram_users WHERE active AND (area_id IS NULL OR area_id = $1)`, [cellId]);
  return r.rows.map((x) => x.chat_id);
}

let running = Promise.resolve();

/** Check the rules, store new alerts and send them. Calls are queued so two checks never overlap. */
function evaluate() {
  running = running.then(evaluateOnce, evaluateOnce);
  return running;
}

async function evaluateOnce() {
  const state = await currentState(new Date());
  const [pt, pc, rq] = await Promise.all([
    query(`SELECT trap_id, level, online FROM trap_state`),
    query(`SELECT cell_id, status FROM cell_state`),
    query(`SELECT kind, topic, trap_id, cell_id, level FROM alerts
            WHERE created_at > now() - make_interval(hours => $1) ORDER BY created_at DESC, id DESC`, [cfg.alerts.cooldownHours]),
  ]);
  const prev = {
    traps: Object.fromEntries(pt.rows.map((r) => [r.trap_id, r])),
    cells: Object.fromEntries(pc.rows.map((r) => [r.cell_id, r])),
  };
  const planned = planAlerts(state, prev, rq.rows);

  const client = await pool.connect();
  const saved = [];
  try {
    await client.query('BEGIN');
    for (const t of state.traps) {
      await client.query(
        `INSERT INTO trap_state (trap_id, level, online, updated_at) VALUES ($1,$2,$3,now())
         ON CONFLICT (trap_id) DO UPDATE SET level = EXCLUDED.level, online = EXCLUDED.online, updated_at = now()`,
        [t.trap_id, t.level, t.online]);
    }
    for (const c of state.cells) {
      await client.query(
        `INSERT INTO cell_state (cell_id, status, updated_at) VALUES ($1,$2,now())
         ON CONFLICT (cell_id) DO UPDATE SET status = EXCLUDED.status, updated_at = now()`, [c.id, c.status]);
    }
    for (const a of planned) {
      const r = await client.query(
        `INSERT INTO alerts (kind, topic, trap_id, cell_id, level, message) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [a.kind, a.topic, a.trap_id, a.cell_id, a.level, a.message]);
      saved.push({ ...a, id: r.rows[0].id });
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  for (const a of saved) {
    if (!telegram.enabled()) continue;
    const chats = await recipientsFor(a.cell_id);
    let ok = 0;
    for (const chatId of chats) {
      try { await telegram.send(chatId, a.message); ok++; } catch (e) { console.error(`Telegram send to ${chatId} failed: ${e.message}`); }
    }
    if (ok) await query(`UPDATE alerts SET sent_at = now(), recipients = $2 WHERE id = $1`, [a.id, ok]);
  }
  if (saved.length) console.log(`Alerts: ${saved.length} new (${saved.map((a) => `${a.kind} ${a.trap_id || a.cell_id}`).join(', ')})`);
  return saved;
}

module.exports = { planAlerts, evaluate };
