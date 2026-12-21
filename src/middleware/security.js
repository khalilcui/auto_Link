// Extra protection for the API: an Origin check and a login rate limit.
// The Origin check stops other websites from sending changing requests with the user's cookie (CSRF).

const { rateLimit } = require('express-rate-limit'); // counts requests per IP address
const { isAllowedOrigin } = require('../config'); // our own website (APP_ORIGIN or the same host)

// For every changing request (POST, PATCH, ...) the Origin (or Referer) must be this site
function checkOrigin(req, res, next) { // runs before every /api route
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next(); // reading is safe, no check needed
  let origin = req.get('origin'); // browsers send this on fetch POST requests
  if (!origin && req.get('referer')) { // no Origin header: try Referer
    try { // URL() throws on bad input
      origin = new URL(req.get('referer')).origin; // fall back to the page the request came from
    } catch { // bad Referer
      origin = null; // a broken Referer counts as missing
    }
  }
  if (!isAllowedOrigin(origin, req.get('host'))) return res.status(403).json({ error: 'Request blocked: it did not come from this website.' }); // reject other sites
  next(); // same site: continue
}

// At most 10 failed logins per IP address in 15 minutes
const loginLimiter = rateLimit({ // the limiter middleware
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10, // 10 tries in that time
  skipSuccessfulRequests: true, // a correct login does not count
  standardHeaders: 'draft-7', // send RateLimit headers so the browser knows the limit
  legacyHeaders: false, // do not send the old X-RateLimit headers
  handler: (req, res) => res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes and try again.' }), // our error format
});

module.exports = { checkOrigin, loginLimiter }; // used in server.js
