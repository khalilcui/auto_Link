// Shared PostgreSQL connection pool.
// A pool keeps a few open connections and reuses them, which is faster than connecting for every query.
// The connection settings come from environment variables (see src/config.js).
const { Pool } = require('pg'); // PostgreSQL client for Node.js
const { dbSettings } = require('./config'); // DATABASE_URL or DB_* values

const pool = new Pool(dbSettings()); // one pool for the whole app

module.exports = pool; // every route file uses this one pool
