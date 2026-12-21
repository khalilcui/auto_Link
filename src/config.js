// Settings that change between this computer and the hosting server, all read from environment variables.
// Locally they come from the .env file; on the host (for example Render) you type them in its dashboard.
// Nothing secret is written here: only the names of the variables.
require('dotenv').config(); // load .env into process.env (does nothing if there is no .env file)

const isProduction = process.env.NODE_ENV === 'production'; // true on the hosting server
const serverless = Boolean(process.env.VERCEL); // Vercel sets VERCEL=1: no long-running server, so no Socket.IO

// PostgreSQL connection settings: DATABASE_URL (one line, used by hosts) or separate DB_* values (used locally)
function dbSettings(database) { // database = optional name to connect to instead (used by db:setup)
  const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined; // hosted databases often need SSL
  if (process.env.DATABASE_URL) return { connectionString: process.env.DATABASE_URL, ssl }; // e.g. postgres://user:pass@host:5432/autolink
  return { // separate values from .env
    host: process.env.DB_HOST, // e.g. localhost
    port: Number(process.env.DB_PORT) || 5432, // PostgreSQL port (5433 on this computer)
    user: process.env.DB_USER, // autolink_user
    password: process.env.DB_PASSWORD, // only stored in .env, never in the code
    database: database || process.env.DB_NAME || 'autolink', // autolink
    ssl, // usually off on localhost
  };
}

// Websites allowed to send changing requests and open sockets, e.g. "https://autolink.onrender.com"
const allowedOrigins = (process.env.APP_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean); // comma-separated list, no trailing "/"

// True when a request's Origin is our own website
function isAllowedOrigin(origin, host) { // origin = header sent by the browser, host = our host name
  if (!origin) return false; // no Origin: not allowed here
  if (allowedOrigins.length) return allowedOrigins.includes(origin); // APP_ORIGIN set: only those sites
  return origin === `http://${host}` || origin === `https://${host}`; // not set: the same host as this server
}

module.exports = { // used by server.js, db.js, socket.js, security.js and the scripts
  isProduction, // production mode?
  serverless, // running on Vercel?
  port: Number(process.env.PORT) || 3000, // the host gives PORT; 3000 on this computer
  dbSettings, // database connection
  isAllowedOrigin, // Origin check
};
