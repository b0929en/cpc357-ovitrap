// Minimal Telegram Bot API client (Node's built-in fetch, no extra packages).
// The token is only ever placed in the request URL. It is never logged.
const cfg = require('./config');

const enabled = () => Boolean(cfg.telegram.token);

async function call(method, body, timeoutMs = 15000) {
  if (!enabled()) throw new Error('Telegram is not configured (TELEGRAM_BOT_TOKEN is empty)');
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${cfg.telegram.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const err = new Error(`could not reach Telegram (${e.cause?.code || e.name})`);
    err.network = true;
    throw err;
  }
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    const err = new Error(`${method}: ${json.description || `HTTP ${res.status}`}`);
    err.code = json.error_code || res.status;
    err.retryAfter = json.parameters?.retry_after;
    throw err;
  }
  return json.result;
}

/** Send a text message, waiting once if Telegram asks us to slow down. */
async function send(chatId, text, extra = {}) {
  try {
    return await call('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
  } catch (e) {
    if (e.code === 429 && e.retryAfter) {
      await new Promise((r) => setTimeout(r, (e.retryAfter + 1) * 1000));
      return call('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
    }
    throw e;
  }
}

module.exports = { enabled, call, send };
