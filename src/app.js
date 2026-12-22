// Auto Link - the Express application (shared by the normal server and by Vercel).
// It sets security headers, sessions, serves the pages and files, mounts every API route and protects the dashboards by role.
// src/server.js runs it as a normal server with Socket.IO; api/index.js hands it to Vercel as a serverless function.
const config = require('./config'); // settings from environment variables (.env locally)
const fs = require('fs'); // read HTML files from disk
const path = require('path'); // build file paths that work on Windows and Linux
const crypto = require('crypto'); // make random nonces for the security policy
const express = require('express'); // the web framework
const helmet = require('helmet'); // adds security headers such as the Content Security Policy
const session = require('express-session'); // remembers who is logged in between requests
const PgSession = require('connect-pg-simple')(session); // stores those sessions in PostgreSQL
const pool = require('./db'); // shared PostgreSQL connection pool
const authRoutes = require('./routes/auth'); // register, login, logout, me
const { requireRole, dashboardFor } = require('./middleware/auth'); // role protection helpers
const { checkOrigin, loginLimiter } = require('./middleware/security'); // Origin check + login rate limit

if (!process.env.SESSION_SECRET) { // without a secret, session cookies could be forged
  console.error('SESSION_SECRET is missing in .env'); // tell the developer what is wrong
  process.exit(1); // stop the server
}

const app = express(); // create the Express application
if (config.isProduction) app.set('trust proxy', 1); // behind the host's HTTPS proxy: trust its headers (secure cookie, real IP)
const ROOT = path.join(__dirname, '..'); // project folder (one level above src)
const PUBLIC = path.join(ROOT, 'public'); // our HTML, CSS and browser JavaScript
const MODULES = path.join(ROOT, 'node_modules'); // installed libraries (three, gsap)

// A fresh nonce per request lets the inline import map run under the CSP
app.use((req, res, next) => { // runs for every request
  res.locals.nonce = crypto.randomBytes(16).toString('base64'); // 16 random bytes as text
  next(); // continue to the next middleware
});
app.use( // add security headers
  helmet({ // security headers
    contentSecurityPolicy: { // which sources the browser may load
      directives: { // one rule per kind of file
        defaultSrc: ["'self'"], // by default only our own site
        scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.nonce}'`], // our scripts + the inline import map with this nonce
        styleSrc: ["'self'", "'unsafe-inline'"], // our CSS; GSAP sets inline styles
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'], // images, canvas textures and map tiles
        connectSrc: ["'self'"], // fetch and Socket.IO only to our server
        upgradeInsecureRequests: null, // off, so http://localhost keeps working
      },
    },
    // OpenStreetMap blocks tile requests without a Referer. This sends only our site name (not the full page address) to other sites.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

// Tab icon: a small red "AL" square (no file request ends in a 404)
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#15181B"/><text x="32" y="43" font-family="Arial Black,Arial,sans-serif" font-size="28" font-weight="900" text-anchor="middle" fill="#F3F1EA">A<tspan fill="#FF4033">L</tspan></text></svg>';
app.get('/favicon.ico', (req, res) => res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(FAVICON));

app.use(express.json()); // read JSON request bodies into req.body
// The session middleware is kept in a variable so Socket.IO can use the same login
const sessionMiddleware = session({ // create the session middleware
    store: new PgSession({ pool, tableName: 'session' }), // save sessions in the "session" table
    name: 'autolink.sid', // cookie name
    secret: process.env.SESSION_SECRET, // signs the cookie so it cannot be faked
    resave: false, // do not save unchanged sessions again
    saveUninitialized: false, // no session (and no cookie) until someone logs in
    cookie: { // cookie settings
      httpOnly: true, // JavaScript in the page cannot read the cookie
      sameSite: 'lax', // other sites cannot send it with their forms
      secure: config.isProduction, // HTTPS-only cookie in production
      maxAge: 1000 * 60 * 60 * 24 * 7, // stay logged in for 7 days
    },
  });
app.use(sessionMiddleware); // use it for every request

// Public assets and browser libraries (served from node_modules)
app.use('/css', express.static(path.join(PUBLIC, 'css'))); // stylesheets
app.use('/js', express.static(path.join(PUBLIC, 'js'))); // browser scripts
app.use('/assets', express.static(path.join(PUBLIC, 'assets'))); // optional car.glb model
app.use('/vendor/three', express.static(path.join(MODULES, 'three'))); // Three.js for the 3D car
app.use('/vendor/gsap', express.static(path.join(MODULES, 'gsap', 'dist'))); // GSAP + ScrollTrigger
app.use('/vendor/leaflet', express.static(path.join(MODULES, 'leaflet', 'dist'))); // Leaflet maps

// Send an HTML page with the request's nonce filled in
function sendPage(res, file, extra = {}) { // used for home and login
  let html = fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace(/__NONCE__/g, res.locals.nonce); // put the nonce in the page
  for (const [key, value] of Object.entries(extra)) html = html.replace(new RegExp(key, 'g'), value); // fill other placeholders
  res.type('html').send(html); // send it as an HTML page
}

// Only allow same-site paths as a "next" address
function safeNext(value) { // used by /login?next=...
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null; // "//evil.com" is another site
}

// Home page with the 3D car
app.get('/', (req, res) => { // the home page
  const hasGlb = fs.existsSync(path.join(PUBLIC, 'assets', 'car.glb')); // is there a real 3D model file?
  sendPage(res, 'home.html', { __HAS_GLB__: String(hasGlb) }); // tell the page "true" or "false"
});

// Login / register page: logged-in users go straight on
app.get('/login', (req, res) => { // the login page
  if (req.session.user) return res.redirect(safeNext(req.query.next) || dashboardFor(req.session.user.role)); // already logged in
  sendPage(res, 'login.html'); // show the form
});

// On serverless hosts (Vercel) Socket.IO cannot run. This tiny script replaces its browser file,
// so the pages notice there is no live connection and refresh their data every few seconds instead.
if (config.serverless) app.get('/socket.io/socket.io.js', (req, res) => res.type('application/javascript').send('// No live connection on this host: pages refresh every few seconds instead.\n')); // window.io stays undefined

app.use('/api', checkOrigin); // changing API requests must come from this site
app.use('/api/auth/login', loginLimiter); // at most 10 failed logins per 15 minutes
app.use('/api/auth', authRoutes); // accounts
app.use('/api/cars', require('./routes/cars')); // client cars
app.use('/api/mechanics', require('./routes/mechanics')); // mechanic profiles
app.use('/api/requests', require('./routes/requests')); // repair requests and job steps
app.use('/api/offers', require('./routes/offers')); // bargaining, chat, accept
app.use('/api/admin', require('./routes/admin')); // admin tools
app.use('/api/profile', require('./routes/profile')); // own profile and profile pictures

// Protected dashboards: one per role
for (const role of ['client', 'mechanic', 'admin']) { // three protected folders
  app.use(`/${role}`, requireRole(role), express.static(path.join(PUBLIC, role))); // e.g. /client only for clients
}

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' })); // unknown API address: JSON error
app.use((req, res) => res.status(404).send('Not found')); // unknown page

module.exports = { app, sessionMiddleware }; // used by src/server.js and api/index.js
