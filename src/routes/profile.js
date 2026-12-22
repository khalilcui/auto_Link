// Profile API: the logged-in user's own details and profile picture.
// Pictures are stored in PostgreSQL (table avatars) because Vercel does not keep uploaded files.
// A user can only change their own picture. Only logged-in users can see pictures.

const express = require('express'); // web framework
const pool = require('../db'); // PostgreSQL pool
const { requireRole } = require('../middleware/auth'); // login / role check
const { wrap, httpError, toInt } = require('../lib/http'); // helpers
const { AVATAR_V } = require('../lib/avatar'); // picture version (for links)

const router = express.Router(); // mini app for /api/profile
router.use(requireRole('client', 'mechanic', 'admin')); // every route needs a login

const MAX_BYTES = 1024 * 1024; // 1 MB

// Find the real file type from the first bytes (the browser's Content-Type can lie)
function detectType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'; // JPEG starts with FF D8 FF
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'; // PNG signature
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'; // WebP: RIFF....WEBP
  return null; // anything else (SVG, GIF, text, ...) is refused
}

// Read the raw image body, at most 1 MB, with clear JSON errors
const rawBody = express.raw({ type: () => true, limit: MAX_BYTES }); // accept any Content-Type, we check the bytes ourselves
function readImage(req, res, next) {
  rawBody(req, res, (err) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') return res.status(400).json({ error: 'The picture must be 1 MB or smaller.' });
    res.status(400).json({ error: 'Could not read the picture. Please try again.' });
  });
}

// GET /api/profile/me - my name, role, email and picture version
router.get('/me', wrap(async (req, res) => {
  const { id } = req.session.user;
  const { rows } = await pool.query(`SELECT u.id, u.name, u.email, u.role, ${AVATAR_V('u.id')} AS avatar_v FROM users u WHERE u.id = $1`, [id]);
  if (!rows[0]) throw httpError(404, 'User not found');
  res.json({ user: rows[0] });
}));

// PUT /api/profile/avatar - upload or change my picture (body = the image bytes, already resized to 256x256 in the browser)
router.put('/avatar', readImage, wrap(async (req, res) => {
  const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0); // the uploaded bytes
  if (!buf.length) throw httpError(400, 'Choose a picture first.');
  if (buf.length > MAX_BYTES) throw httpError(400, 'The picture must be 1 MB or smaller.');
  const mime = detectType(buf); // real type from the bytes
  if (!mime) throw httpError(400, 'Only JPG, PNG or WebP pictures are allowed.');
  const { rows } = await pool.query( // insert, or replace my old picture
    `INSERT INTO avatars (user_id, mime, data, updated_at) VALUES ($1, $2, $3, NOW())
     ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = NOW()
     RETURNING (EXTRACT(EPOCH FROM updated_at) * 1000)::bigint AS avatar_v`, [req.session.user.id, mime, buf]); // always my own id from the session
  res.json({ avatar_v: rows[0].avatar_v });
}));

// DELETE /api/profile/avatar - remove my picture (initials are shown again)
router.delete('/avatar', wrap(async (req, res) => {
  await pool.query('DELETE FROM avatars WHERE user_id = $1', [req.session.user.id]); // only my own row
  res.json({ avatar_v: null });
}));

// GET /api/profile/avatar/:userId - the picture itself (logged-in users only)
router.get('/avatar/:userId', wrap(async (req, res) => {
  const userId = toInt(req.params.userId);
  if (!userId) throw httpError(404, 'Picture not found');
  const { rows } = await pool.query('SELECT mime, data FROM avatars WHERE user_id = $1', [userId]);
  if (!rows[0]) throw httpError(404, 'Picture not found');
  res.set('Content-Type', rows[0].mime); // jpeg, png or webp only
  res.set('Cache-Control', req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache'); // links carry ?v=version, so a new picture gets a new link
  res.send(rows[0].data);
}));

module.exports = router; // mounted at /api/profile
