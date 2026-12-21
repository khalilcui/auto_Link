// Mechanics API: a mechanic manages his own profile; a client finds verified mechanics nearby.
// CNIC and the exact workshop location are only returned to the mechanic himself (and admins in admin.js).

const express = require('express'); // web framework
const pool = require('../db'); // PostgreSQL pool
const { requireRole } = require('../middleware/auth'); // role check
const { wrap, httpError, toInt, toNumberIn } = require('../lib/http'); // helpers
const { PARTS } = require('../lib/constants'); // allowed skills
const { roadKm, etaMinutes, roundKm } = require('../lib/geo'); // distance helpers

const router = express.Router(); // mini app for /api/mechanics
const CNIC_RE = /^\d{5}-\d{7}-\d$/; // format 00000-0000000-0

// GET /api/mechanics/me - own profile, private data, stats, active job and reviews
router.get('/me', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const id = req.session.user.id; // the logged-in mechanic
  await pool.query('INSERT INTO mechanics (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]); // older accounts may miss a row
  await pool.query('INSERT INTO mechanic_private (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]); // same for private data
  const profile = (await pool.query( // profile + private data
    `SELECT m.skills, m.experience_years, m.base_rate, m.bio, m.is_online, m.status, m.rating_avg, m.jobs_done,
            p.cnic, p.lat, p.lng, p.area, u.name, u.phone
       FROM mechanics m JOIN mechanic_private p ON p.user_id = m.user_id JOIN users u ON u.id = m.user_id
      WHERE m.user_id = $1`, [id])).rows[0]; // one row with everything about this mechanic
  const stats = (await pool.query( // earnings and finished jobs
    `SELECT COALESCE(SUM(final_price), 0)::int AS earnings, COUNT(*)::int AS completed
       FROM requests WHERE mechanic_id = $1 AND status = 'done'`, [id])).rows[0]; // money earned and jobs finished
  const reviews = (await pool.query( // latest 5 reviews
    `SELECT r.stars, r.comment, r.created_at, u.name AS client_name
       FROM reviews r JOIN users u ON u.id = r.client_id WHERE r.mechanic_id = $1 ORDER BY r.created_at DESC LIMIT 5`, [id])).rows; // latest reviews
  const complete = profile.skills.length > 0 && profile.base_rate > 0 && CNIC_RE.test(profile.cnic || '') && profile.lat !== null; // profile filled in?
  res.json({ profile: { ...profile, rating_avg: Number(profile.rating_avg), complete }, stats, reviews }); // send it all
}));

// PATCH /api/mechanics/me - update profile fields and/or the online switch
router.patch('/me', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const id = req.session.user.id; // the logged-in mechanic
  const b = req.body; // shorter name
  await pool.query('INSERT INTO mechanics (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]); // make sure rows exist
  await pool.query('INSERT INTO mechanic_private (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]); // private row too

  // Only the online switch was sent
  if (Object.keys(b).length === 1 && typeof b.is_online === 'boolean') { // the body has only is_online
    const { rows } = await pool.query('SELECT status FROM mechanics WHERE user_id = $1', [id]); // current status
    if (b.is_online && rows[0].status !== 'verified') throw httpError(403, 'You can go online after an admin verifies your profile.'); // pending mechanics stay offline
    await pool.query('UPDATE mechanics SET is_online = $1 WHERE user_id = $2', [b.is_online, id]); // save the switch
    return res.json({ is_online: b.is_online }); // confirm
  }

  // Full profile update: check every field
  const skills = Array.isArray(b.skills) ? [...new Set(b.skills)] : []; // remove duplicates
  if (skills.length === 0 || !skills.every((s) => PARTS.includes(s))) throw httpError(400, 'Choose at least one skill'); // only known parts
  const experience = toInt(b.experience_years); // years of experience
  if (experience === null || experience < 0 || experience > 60) throw httpError(400, 'Experience must be between 0 and 60 years'); // experience out of range
  const baseRate = toInt(b.base_rate); // starting price in Rs.
  if (baseRate === null || baseRate < 100 || baseRate > 100000) throw httpError(400, 'Base rate must be between Rs. 100 and Rs. 100,000'); // rate out of range
  const bio = String(b.bio || '').trim().slice(0, 300); // short description, max 300 characters
  const cnic = String(b.cnic || '').trim(); // made-up CNIC only
  if (!CNIC_RE.test(cnic)) throw httpError(400, 'CNIC must look like 00000-0000000-0'); // wrong CNIC format
  const lat = toNumberIn(b.lat, -90, 90); // workshop latitude
  const lng = toNumberIn(b.lng, -180, 180); // workshop longitude
  if (lat === null || lng === null) throw httpError(400, 'Set your workshop location'); // location missing
  const area = String(b.area || '').trim().slice(0, 120); // workshop area name, e.g. "Wah Cantt"

  // Status, rating and job count are never taken from the request body.
  // A rejected mechanic who fixes the profile goes back to "pending" for a new check.
  await pool.query( // save the public profile
    `UPDATE mechanics SET skills = $1, experience_years = $2, base_rate = $3, bio = $4,
            status = CASE WHEN status = 'rejected' THEN 'pending' ELSE status END
      WHERE user_id = $5`, [skills, experience, baseRate, bio, id]);
  await pool.query('UPDATE mechanic_private SET cnic = $1, lat = $2, lng = $3, area = $4 WHERE user_id = $5', [cnic, lat, lng, area, id]); // private part
  res.json({ ok: true }); // the page reloads the profile afterwards
}));

// GET /api/mechanics/nearby?lat=&lng= - verified mechanics with rounded distance (for clients)
router.get('/nearby', requireRole('client'), wrap(async (req, res) => { // only clients
  const lat = toNumberIn(req.query.lat, -90, 90); // client position
  const lng = toNumberIn(req.query.lng, -180, 180); // client longitude
  if (lat === null || lng === null) throw httpError(400, 'Location is missing'); // both numbers are needed
  const { rows } = await pool.query( // all verified mechanics
    `SELECT u.id, u.name, m.skills, m.experience_years, m.base_rate, m.rating_avg, m.jobs_done, m.is_online, p.lat, p.lng
       FROM mechanics m JOIN users u ON u.id = m.user_id JOIN mechanic_private p ON p.user_id = m.user_id
      WHERE m.status = 'verified'`); // only verified mechanics
  const list = rows.map((r) => { // add the distance to each
    const km = roadKm(lat, lng, r.lat, r.lng); // distance from the client
    return { id: r.id, name: r.name, skills: r.skills, experience_years: r.experience_years, base_rate: r.base_rate, // public fields only
      rating_avg: Number(r.rating_avg), jobs_done: r.jobs_done, is_online: r.is_online, km: roundKm(km), minutes: etaMinutes(km) }; // no exact location
  }).sort((a, b) => (a.km ?? 999) - (b.km ?? 999)); // nearest first
  res.json({ mechanics: list.slice(0, 20) }); // at most 20
}));

module.exports = router; // mounted at /api/mechanics
