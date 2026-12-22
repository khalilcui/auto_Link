// Admin API: verify or reject mechanics, see all jobs and simple counts.
// Only admins reach these routes. CNIC is shown here and nowhere else except to the mechanic himself.

const express = require('express'); // web framework
const pool = require('../db'); // PostgreSQL pool
const { requireRole } = require('../middleware/auth'); // role check
const { wrap, httpError, toInt } = require('../lib/http'); // helpers
const { emitTo } = require('../socket'); // live updates

const { AVATAR_V } = require('../lib/avatar'); // picture version for links
const router = express.Router(); // mini app for /api/admin
router.use(requireRole('admin')); // every route below is admin-only

// GET /api/admin/mechanics - all mechanics, pending first
router.get('/mechanics', wrap(async (req, res) => { // list mechanics
  const { rows } = await pool.query( // one query with JOINs
    `SELECT u.id, u.name, u.email, u.phone, u.created_at, m.skills, m.experience_years, m.base_rate, m.status,
            m.rating_avg, m.jobs_done, p.cnic, p.area, ${AVATAR_V('u.id')} AS avatar_v
       FROM users u JOIN mechanics m ON m.user_id = u.id LEFT JOIN mechanic_private p ON p.user_id = u.id
      WHERE u.role = 'mechanic'
      ORDER BY CASE m.status WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, u.created_at DESC`); // pending at the top
  res.json({ mechanics: rows.map((r) => ({ ...r, rating_avg: Number(r.rating_avg) })) }); // rating as a number
}));

// PATCH /api/admin/mechanics/:id - set status to verified or rejected
router.patch('/mechanics/:id', wrap(async (req, res) => { // change a status
  const id = toInt(req.params.id); // which mechanic
  const status = req.body.status; // new status
  if (!['verified', 'rejected'].includes(status)) throw httpError(400, 'Status must be verified or rejected'); // only these two values
  const { rowCount } = await pool.query( // save the new status
    'UPDATE mechanics SET status = $1, is_online = (is_online AND $2) WHERE user_id = $3', // rejected = also offline
    [status, status === 'verified', id]); // a rejected mechanic is also switched offline
  if (!rowCount) throw httpError(404, 'Mechanic not found'); // unknown id
  emitTo(id, 'profile:status', { status }); // the mechanic's page updates live
  res.json({ status }); // confirm
}));

// GET /api/admin/jobs - latest 100 requests with both names
router.get('/jobs', wrap(async (req, res) => { // list jobs
  const { rows } = await pool.query( // jobs with both names
    `SELECT r.id, r.part, r.status, r.offer_price, r.final_price, r.created_at, c.name AS client_name, m.name AS mechanic_name
       FROM requests r JOIN users c ON c.id = r.client_id LEFT JOIN users m ON m.id = r.mechanic_id
      ORDER BY r.created_at DESC LIMIT 100`);
  res.json({ jobs: rows }); // send them
}));

// GET /api/admin/counts - numbers for the top tiles
router.get('/counts', wrap(async (req, res) => { // counts for the tiles
  const { rows } = await pool.query( // five counts in one row
    `SELECT (SELECT COUNT(*)::int FROM users WHERE role = 'client') AS clients,
            (SELECT COUNT(*)::int FROM mechanics WHERE status = 'verified') AS verified,
            (SELECT COUNT(*)::int FROM mechanics WHERE status = 'pending') AS pending,
            (SELECT COUNT(*)::int FROM requests WHERE status = 'open') AS open_requests,
            (SELECT COUNT(*)::int FROM requests WHERE status = 'done') AS done_jobs`); // one row of counts
  res.json({ counts: rows[0] }); // send them
}));

module.exports = router; // mounted at /api/admin
