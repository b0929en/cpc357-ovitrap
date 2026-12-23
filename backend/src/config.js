// Central settings. Thresholds are starting values to be tuned from test data.
const path = require('path');

// Secrets and local settings come from backend/.env (not committed). See .env.example.
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* no .env file: use defaults */ }

module.exports = {
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || 'postgres://ovitrap:ovitrap_dev@127.0.0.1:5433/ovitrap',
  timezone: 'Asia/Kuala_Lumpur',

  // A trap reports every 15 minutes (3 samples per batch). It is offline after 3 missed reports.
  reportIntervalMin: 15,
  offlineAfterReports: 3,

  risk: {
    staleDays: 7,        // no egg check for this long: the level cannot be trusted
    watchMin: 1,         // average of the last two egg checks: 1 or more eggs  -> level 1 (Watch)
    elevatedMin: 10,     //                                     10 or more     -> level 2 (Elevated)
    highMin: 50,         //                                     50 or more     -> level 3 (High)
    risingMin: 20,       // level 3 also when the average is at least this and ...
    risingRatio: 1.5,    // ... at least 1.5 times the average of the two checks before
  },

  // Conditions counted as favourable for breeding (context only; in Penang almost every day qualifies).
  favourable: { airMin: 25, airMax: 32, rhMin: 70, waterMin: 24, waterMax: 30 },

  // Degree-day base temperature for water. Placeholder value, to be confirmed from a source.
  degreeDayBaseC: 10,

  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    joinCode: process.env.TELEGRAM_JOIN_CODE || '',
    polling: process.env.TELEGRAM_POLLING !== 'false',
  },
  alerts: {
    checkEveryMin: 5,    // also checked straight after each egg count is saved
    cooldownHours: 6,    // the same alert is not repeated within this time unless the level rises
  },
  dashboardUrl: (process.env.DASHBOARD_URL || '').replace(/\/$/, ''),
};
