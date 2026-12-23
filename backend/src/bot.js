// Telegram bot commands, read by long polling (works on a laptop, no public address needed).
//   /start <join code>  register and choose an area
//   /area               change the area
//   /status             current Gelugor summary
//   /stop               stop alerts
//   /help               list the commands
const cfg = require('./config');
const { query } = require('./db');
const { currentState } = require('./state');
const { LEVEL_NAMES } = require('./risk');
const telegram = require('./telegram');

const STATUS_LABEL = { none: 'No traps', low: 'Low', watch: 'Watch', elevated: 'Elevated', high_alert: 'High alert' };
const ICON = ['\u{1F7E2}', '\u{1F7E1}', '\u{1F7E0}', '\u{1F534}'];
const HELP = [
  'Smart Ovitrap alerts for Gelugor, Penang.',
  '/status  current risk summary',
  '/area  choose which area you get alerts for',
  '/stop  stop alerts (send /start again to resume)',
  '/help  this list',
].join('\n');

let offset = 0;
let stopped = false;

async function registered(chatId) {
  const r = await query(`SELECT chat_id, active, area_id FROM telegram_users WHERE chat_id = $1`, [chatId]);
  return r.rows[0] && r.rows[0].active ? r.rows[0] : null;
}

async function areaKeyboard() {
  const r = await query(
    `SELECT z.id FROM zones z WHERE z.kind = 'cell' AND EXISTS (SELECT 1 FROM traps t WHERE t.cell_id = z.id) ORDER BY z.id`);
  const rows = [[{ text: 'All of Gelugor', callback_data: 'area:ALL' }]];
  for (let i = 0; i < r.rows.length; i += 5) {
    rows.push(r.rows.slice(i, i + 5).map((c) => ({ text: c.id, callback_data: `area:${c.id}` })));
  }
  return { inline_keyboard: rows };
}

async function statusText() {
  const s = await currentState(new Date());
  const atRisk = s.traps.filter((t) => t.level >= 2).sort((a, b) => b.level - a.level || (b.last_eggs ?? 0) - (a.last_eggs ?? 0));
  const hot = s.cells.filter((c) => c.status === 'high_alert').map((c) => c.id);
  const offline = s.traps.filter((t) => !t.online).map((t) => t.trap_id);
  const lines = [`Gelugor: ${STATUS_LABEL[s.zone.status]}`];
  if (hot.length) lines.push(`High-alert areas: ${hot.join(', ')}`);
  lines.push('', atRisk.length ? 'Traps at level 2 or higher:' : 'No traps at level 2 or higher.');
  for (const t of atRisk) lines.push(`${ICON[t.level]} ${t.trap_id} level ${t.level} ${LEVEL_NAMES[t.level]}, ${t.last_eggs} eggs (area ${t.cell_id})`);
  if (offline.length) lines.push('', `Offline: ${offline.join(', ')}`);
  if (cfg.dashboardUrl) lines.push('', cfg.dashboardUrl);
  return lines.join('\n');
}

async function onMessage(msg) {
  const chatId = msg.chat.id;
  const text = (msg.text || '').trim();
  if (!text.startsWith('/')) return;
  const [rawCmd, ...args] = text.split(/\s+/);
  const cmd = rawCmd.split('@')[0].toLowerCase();

  if (cmd === '/start') {
    const code = args[0] || '';
    const already = await registered(chatId);
    if (!already && cfg.telegram.joinCode && code !== cfg.telegram.joinCode) {
      await telegram.send(chatId, 'This bot is for the Smart Ovitrap team. Send /start followed by the join code, for example /start ABC-123.');
      return;
    }
    const name = msg.chat.title || [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || null;
    await query(
      `INSERT INTO telegram_users (chat_id, name, active) VALUES ($1, $2, true)
       ON CONFLICT (chat_id) DO UPDATE SET active = true, name = EXCLUDED.name`, [chatId, name]);
    await telegram.send(chatId, `You are registered for Smart Ovitrap alerts.\nChoose the area you want alerts for:`,
      { reply_markup: await areaKeyboard() });
    return;
  }

  const user = await registered(chatId);
  if (!user) {
    await telegram.send(chatId, 'Send /start followed by the join code to register.');
    return;
  }
  if (cmd === '/area') {
    await telegram.send(chatId, `You now get alerts for ${user.area_id || 'all of Gelugor'}. Choose a new area:`,
      { reply_markup: await areaKeyboard() });
  } else if (cmd === '/status') {
    await telegram.send(chatId, await statusText());
  } else if (cmd === '/stop') {
    await query(`UPDATE telegram_users SET active = false WHERE chat_id = $1`, [chatId]);
    await telegram.send(chatId, 'Alerts stopped. Send /start to resume.');
  } else {
    await telegram.send(chatId, HELP);
  }
}

async function onCallback(cb) {
  const chatId = cb.message?.chat.id;
  const data = cb.data || '';
  await telegram.call('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  if (!chatId || !data.startsWith('area:') || !(await registered(chatId))) return;
  const choice = data.slice(5);
  let areaId = null;
  if (choice !== 'ALL') {
    const ok = await query(`SELECT 1 FROM zones WHERE id = $1 AND kind = 'cell'`, [choice]);
    if (!ok.rows.length) return;
    areaId = choice;
  }
  await query(`UPDATE telegram_users SET area_id = $2 WHERE chat_id = $1`, [chatId, areaId]);
  const label = areaId ? `area ${areaId}` : 'all of Gelugor';
  await telegram.call('editMessageText', {
    chat_id: chatId, message_id: cb.message.message_id,
    text: `Done. You will get alerts for ${label}.\n\n${HELP}`,
  }).catch(() => telegram.send(chatId, `Done. You will get alerts for ${label}.`));
}

async function pollLoop() {
  while (!stopped) {
    try {
      const updates = await telegram.call('getUpdates',
        { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] }, 40000);
      for (const u of updates) {
        offset = u.update_id + 1;
        try {
          if (u.message) await onMessage(u.message);
          else if (u.callback_query) await onCallback(u.callback_query);
        } catch (e) {
          console.error('Telegram update failed:', e.message);
        }
      }
    } catch (e) {
      if (stopped) break;
      if (e.code === 409) {
        console.error('Telegram: another copy of this bot is already reading messages. Retrying in 60 s. ' +
          'Set TELEGRAM_POLLING=false on all but one computer that uses this token.');
        await new Promise((r) => setTimeout(r, 60000));
      } else if (e.code === 401) {
        console.error('Telegram: the bot token was rejected. Check TELEGRAM_BOT_TOKEN in backend/.env. Bot stopped.');
        return;
      } else {
        console.error(`Telegram: ${e.message}. Retrying in 10 s.`);
        await new Promise((r) => setTimeout(r, 10000));
      }
    }
  }
}

/** Check the token, then start reading commands. Returns the bot username, or null. */
async function start() {
  if (!telegram.enabled()) { console.log('Telegram: no token, alerts are saved but not sent.'); return null; }
  try {
    const me = await telegram.call('getMe');
    await telegram.call('setMyCommands', { commands: [
      { command: 'status', description: 'Current risk summary' },
      { command: 'area', description: 'Choose your alert area' },
      { command: 'stop', description: 'Stop alerts' },
      { command: 'help', description: 'List the commands' },
    ] }).catch(() => {});
    if (cfg.telegram.polling) {
      pollLoop();
      console.log(`Telegram: @${me.username} is sending alerts and reading commands.`);
    } else {
      console.log(`Telegram: @${me.username} is sending alerts. Reading commands is off (TELEGRAM_POLLING=false).`);
    }
    return me.username;
  } catch (e) {
    console.error(`Telegram: ${e.message}. Alerts are saved but not sent.`);
    return null;
  }
}

function stop() { stopped = true; }

module.exports = { start, stop, statusText };
