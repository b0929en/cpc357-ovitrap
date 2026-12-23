const { Pool } = require('pg');
const { databaseUrl } = require('./config');

const pool = new Pool({ connectionString: databaseUrl, max: 5 });
pool.on('error', (err) => console.error('Unexpected database error:', err.message));

module.exports = { pool, query: (text, params) => pool.query(text, params) };
