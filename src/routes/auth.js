// Accounts API: register, log in, log out, and "who am I".
// Passwords are hashed with bcryptjs (cost 10); a new session id is created at every login.
// Login errors never say whether the email exists.
const express = require('express'); // web framework
const bcrypt = require('bcryptjs'); // password hashing
const pool = require('../db'); // PostgreSQL pool
const { dashboardFor } = require('../middleware/auth'); // where each role goes after login

const router = express.Router(); // mini app for /api/auth
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; // simple email shape: text@text.text

// Log the user in: new session id, then save who they are in the session
function startSession(req, user) { // called by register and login
  return new Promise((resolve, reject) => { // wrap the callback API in a Promise so we can await it
    // New session id on login to prevent session fixation
    req.session.regenerate((err) => { // throw away the old session id
      if (err) return reject(err); // could not create a session
      req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role }; // never store the password hash
      req.session.save((err2) => (err2 ? reject(err2) : resolve())); // write it to PostgreSQL before answering
    });
  });
}

// POST /api/auth/register - create a client or mechanic account
router.post('/register', async (req, res) => { // register route
  try { // catch database errors
    const name = (req.body.name || '').trim(); // full name
    const email = (req.body.email || '').trim().toLowerCase(); // emails are stored in lower case
    const phone = (req.body.phone || '').trim(); // optional phone
    const password = req.body.password || ''; // plain password (only used to make the hash)
    const role = req.body.role; // "client" or "mechanic"

    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' }); // missing fields
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email' }); // bad email
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' }); // too short
    if (!['client', 'mechanic'].includes(role)) return res.status(400).json({ error: 'Choose client or mechanic' }); // nobody can register as admin

    const taken = await pool.query('SELECT id FROM users WHERE email = $1', [email]); // is the email used?
    if (taken.rowCount > 0) return res.status(409).json({ error: 'This email is already registered' }); // 409 = conflict

    const hash = await bcrypt.hash(password, 10); // slow salted hash, cost 10
    const result = await pool.query( // insert the new user
      'INSERT INTO users (name, email, phone, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role', // $1..$5 = parameters, never string joins
      [name, email, phone || null, hash, role] // values for $1..$5
    );
    const user = result.rows[0]; // the new user
    // A new mechanic gets an empty profile with status "pending" until an admin verifies him
    if (role === 'mechanic') { // only for mechanics
      await pool.query('INSERT INTO mechanics (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [user.id]); // public profile
      await pool.query('INSERT INTO mechanic_private (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [user.id]); // private data
    }
    await startSession(req, user); // log in straight away
    res.status(201).json({ user: req.session.user, redirect: dashboardFor(user.role) }); // 201 = created, tell the page where to go
  } catch (err) { // any error above
    console.error('Register error:', err.message); // log for the developer
    res.status(500).json({ error: 'Server error' }); // no details for the browser
  }
});

// POST /api/auth/login - check email and password
router.post('/login', async (req, res) => { // login route
  try { // catch database errors
    const email = (req.body.email || '').trim().toLowerCase(); // same format as stored
    const password = req.body.password || ''; // typed password
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' }); // missing fields

    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]); // find the user
    const user = result.rows[0]; // undefined if not found
    if (!user || !(await bcrypt.compare(password, user.password_hash))) { // unknown email or wrong password
      return res.status(401).json({ error: 'Wrong email or password' }); // same message for both cases
    }
    await startSession(req, user); // new session id + save the user
    res.json({ user: req.session.user, redirect: dashboardFor(user.role) }); // where to go next
  } catch (err) { // any error above
    console.error('Login error:', err.message); // log for the developer
    res.status(500).json({ error: 'Server error' }); // generic error
  }
});

// POST /api/auth/logout - end the session
router.post('/logout', (req, res) => { // logout route
  req.session.destroy(() => { // delete the session row in PostgreSQL
    res.clearCookie('autolink.sid'); // remove the cookie in the browser
    res.json({ ok: true }); // done
  });
});

// GET /api/auth/me - who is logged in
router.get('/me', (req, res) => { // who am I
  // 200 with user: null when logged out, so the home page has no console error
  res.json({ user: req.session.user || null }); // the user or null
});

module.exports = router; // mounted at /api/auth in server.js
