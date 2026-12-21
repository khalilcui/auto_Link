// Shared PostgreSQL connection pool.
// A pool keeps a few open connections and reuses them, which is faster than connecting for every query.
// The connection settings come from environment variables (see src/config.js).
const { Pool } = require('pg'); // PostgreSQL client for Node.js
const { dbSettings, serverless } = require('./config'); // DATABASE_URL or DB_* values

const pool = new Pool({ ...dbSettings(), max: serverless ? 3 : 10 }); // serverless: many small copies run at once, so few connections each

module.exports = pool; // every route file uses this one pool
