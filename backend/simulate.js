// Adds a new reading for every simulated trap on a timer, so the dashboard shows live updates.
//   node simulate.js            one reading per trap every 60 seconds (INTERVAL_S to change)
// Later, the same readings arrive from the NodeMCU through MQTT instead.
const { pool } = require('./src/db');
const { mulberry32, sample } = require('./src/weather');

const INTERVAL_S = Number(process.env.INTERVAL_S) || 60;
const OFFLINE_TRAP = process.env.OFFLINE_TRAP || 'T14';
const rand = mulberry32(Date.now());

async function tick() {
  const traps = await pool.query(`SELECT trap_id, is_real FROM traps ORDER BY trap_id`);
  for (let i = 0; i < traps.rows.length; i++) {
    const t = traps.rows[i];
    if (t.trap_id === OFFLINE_TRAP) continue;
    const last = await pool.query(`SELECT water_c FROM readings WHERE trap_id = $1 ORDER BY ts DESC LIMIT 1`, [t.trap_id]);
    const bias = ((mulberry32(1000 + i)() - 0.5) * 1.6);
    const s = sample(new Date(), bias, last.rows[0] ? last.rows[0].water_c : null, rand);
    await pool.query(
      `INSERT INTO readings (trap_id, ts, air_c, rh, water_c, rssi, simulated) VALUES ($1, now(), $2, $3, $4, $5, true)`,
      [t.trap_id, s.air_c, s.rh, s.water_c, Math.round(-62 - rand() * 14)]);
  }
  console.log(new Date().toISOString(), 'added readings for', traps.rows.length - 1, 'traps');
}

console.log(`Simulating one reading per trap every ${INTERVAL_S} s (offline demo trap: ${OFFLINE_TRAP}). Ctrl+C to stop.`);
tick().catch((e) => console.error(e.message));
setInterval(() => tick().catch((e) => console.error(e.message)), INTERVAL_S * 1000);
process.on('SIGINT', async () => { await pool.end(); process.exit(0); });
