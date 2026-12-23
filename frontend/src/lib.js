// Shared constants and helpers for the dashboard.
export const LEVEL_NAMES = ['Low', 'Watch', 'Elevated', 'High'];
export const LEVEL_COLORS = ['#2f9e44', '#e8b100', '#f08c00', '#e03131'];
export const NO_DATA = '#adb5bd';
export const STATUS = {
  none: { label: 'No traps', color: NO_DATA, rank: 0 },
  low: { label: 'Low', color: LEVEL_COLORS[0], rank: 1 },
  watch: { label: 'Watch', color: LEVEL_COLORS[1], rank: 2 },
  elevated: { label: 'Elevated', color: LEVEL_COLORS[2], rank: 3 },
  high_alert: { label: 'High alert', color: LEVEL_COLORS[3], rank: 4 },
};
const TZ = 'Asia/Kuala_Lumpur';

export const levelColor = (l) => (l == null ? NO_DATA : LEVEL_COLORS[l]);
export const levelLabel = (l) => (l == null ? 'No data' : `${l} ${LEVEL_NAMES[l]}`);

export async function api(path, opts) {
  const r = await fetch(path, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body;
}

export const fmtDateTime = (iso) => (iso
  ? new Date(iso).toLocaleString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'never');
export const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short' });
export const fmtDayName = (iso) => new Date(`${iso}T12:00:00+08:00`).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' });
export const fmtHour = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

export function ago(iso) {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 2) return 'just now';
  if (m < 90) return `${m} min ago`;
  if (m < 2880) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

/** "+2 since last week", "no change since last week" */
export function deltaText(now, before, unit = '') {
  if (before == null) return null;
  const d = now - before;
  if (d === 0) return { text: 'no change in 7 days', dir: 0 };
  return { text: `${d > 0 ? '+' : ''}${d}${unit} in 7 days`, dir: Math.sign(d) };
}
