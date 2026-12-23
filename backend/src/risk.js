// Risk levels from egg checks. Levels: 0 Low, 1 Watch, 2 Elevated, 3 High.
// Eggs are the only direct evidence, so they decide the level. Temperature and humidity
// are shown as context, because in Penang nearly every day is favourable for breeding.
const cfg = require('./config');

const LEVEL_NAMES = ['Low', 'Watch', 'Elevated', 'High'];

function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

/**
 * Level at check index i of a time-ordered list of egg checks [{ts, count}, ...].
 * Uses the average of the last two checks, to damp single noisy counts.
 */
function levelAt(checks, i, now = new Date()) {
  const c = cfg.risk;
  const last2 = checks.slice(Math.max(0, i - 1), i + 1).map((x) => x.count);
  const prev2 = checks.slice(Math.max(0, i - 3), Math.max(0, i - 1)).map((x) => x.count);
  const a = avg(last2);
  const p = avg(prev2);
  const reasons = [`Average of the last ${last2.length} egg check(s): ${a.toFixed(1)} eggs`];

  const ageDays = (now - new Date(checks[i].ts)) / 864e5;
  if (i === checks.length - 1 && ageDays > c.staleDays) {
    reasons.push(`No egg check for ${Math.floor(ageDays)} days (limit ${c.staleDays}), so the level may be out of date`);
  }
  if (a >= c.highMin) {
    reasons.push(`${c.highMin} or more eggs gives level 3`);
    return { level: 3, reasons, avg: a };
  }
  if (a >= c.risingMin && prev2.length === 2 && p > 0 && a >= c.risingRatio * p) {
    reasons.push(`Rising: ${a.toFixed(1)} against ${p.toFixed(1)} before (${c.risingRatio} times or more) gives level 3`);
    return { level: 3, reasons, avg: a };
  }
  if (a >= c.elevatedMin) {
    reasons.push(`${c.elevatedMin} to ${c.highMin - 1} eggs gives level 2`);
    return { level: 2, reasons, avg: a };
  }
  if (a >= c.watchMin) {
    reasons.push(`${c.watchMin} to ${c.elevatedMin - 1} eggs gives level 1`);
    return { level: 1, reasons, avg: a };
  }
  reasons.push('Almost no eggs gives level 0');
  return { level: 0, reasons, avg: a };
}

/** Level now for a trap (null when it has no egg checks at all). */
function currentLevel(checks, now = new Date()) {
  if (!checks.length) return null;
  return levelAt(checks, checks.length - 1, now);
}

/** Level at every check, for the history chart. */
function levelHistory(checks, now = new Date()) {
  return checks.map((c, i) => ({ ts: c.ts, count: c.count, ...levelAt(checks, i, now) }));
}

/**
 * Status of a group of traps (a cell or the whole zone).
 * High alert: any trap at level 3, or two or more traps at level 2 or higher.
 */
function groupStatus(levels) {
  const known = levels.filter((l) => l !== null && l !== undefined);
  if (!known.length) return { status: 'none', maxLevel: null, label: 'No traps' };
  const max = Math.max(...known);
  const atLeast2 = known.filter((l) => l >= 2).length;
  if (max >= 3 || atLeast2 >= 2) return { status: 'high_alert', maxLevel: max, label: 'High alert' };
  if (max === 2) return { status: 'elevated', maxLevel: max, label: 'Elevated' };
  if (max === 1) return { status: 'watch', maxLevel: max, label: 'Watch' };
  return { status: 'low', maxLevel: max, label: 'Low' };
}

/** Is a reading in the favourable range for breeding? Context only. */
function isFavourable(r) {
  const f = cfg.favourable;
  return r.air_c >= f.airMin && r.air_c <= f.airMax && r.rh > f.rhMin &&
    r.water_c >= f.waterMin && r.water_c <= f.waterMax;
}

module.exports = { LEVEL_NAMES, levelAt, currentLevel, levelHistory, groupStatus, isFavourable };
