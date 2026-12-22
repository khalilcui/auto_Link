// Offers API: bargaining (counter-offers), chat messages and accepting one offer.
// Only the two sides of an offer (the request's client and the offer's mechanic) may read or change it.

const express = require('express'); // web framework
const crypto = require('crypto'); // secure random arrival code
const pool = require('../db'); // PostgreSQL pool
const { requireRole } = require('../middleware/auth'); // role check
const { wrap, httpError, toInt } = require('../lib/http'); // helpers
const { emitTo } = require('../socket'); // live updates
const { AVATAR_V } = require('../lib/avatar'); // picture version for links
const { roadKm, etaMinutes, roundKm } = require('../lib/geo'); // distance helpers

const router = express.Router(); // mini app for /api/offers
router.use(requireRole('client', 'mechanic')); // admins do not bargain

// Load an offer with its request, and check the user is one of its two sides
async function offerForUser(offerId, user) { // used by counter, messages and chat
  const { rows } = await pool.query( // one query with a JOIN
    `SELECT o.*, r.client_id, r.status AS request_status
       FROM offers o JOIN requests r ON r.id = o.request_id WHERE o.id = $1`, [offerId]); // offer + request owner
  const o = rows[0]; // undefined if the id is unknown
  const allowed = o && ((user.role === 'client' && o.client_id === user.id) || (user.role === 'mechanic' && o.mechanic_id === user.id)); // one of the two sides
  if (!allowed) throw httpError(404, 'Offer not found'); // everyone else: not found
  return o; // the checked offer
}

// GET /api/offers/mine - mechanic's offers and jobs with request info (rounded distance, no address)
router.get('/mine', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const id = req.session.user.id; // logged-in mechanic
  const me = (await pool.query('SELECT lat, lng FROM mechanic_private WHERE user_id = $1', [id])).rows[0] || {}; // his workshop
  const { rows } = await pool.query( // his offers with request info
    `SELECT o.id, o.request_id, o.price, o.last_by, o.status, o.updated_at,
            r.part, r.description, r.offer_price, r.final_price, r.status AS request_status, r.mechanic_id, r.updated_at AS request_updated,
            c.make, c.model, c.year, u.id AS client_id, u.name AS client_name, ${AVATAR_V('u.id')} AS client_avatar_v, p.lat, p.lng
       FROM offers o JOIN requests r ON r.id = o.request_id JOIN cars c ON c.id = r.car_id
       JOIN users u ON u.id = r.client_id JOIN request_private p ON p.request_id = r.id
      WHERE o.mechanic_id = $1 ORDER BY o.updated_at DESC`, [id]); // only his own offers
  const offers = rows.map(({ lat, lng, mechanic_id, ...o }) => { // never send the exact location here
    const km = roadKm(me.lat, me.lng, lat, lng); // distance from his workshop
    return { ...o, is_my_job: mechanic_id === id, km: roundKm(km), minutes: etaMinutes(km) }; // rounded, plus whether he won the job
  });
  res.json({ offers }); // send the list
}));

// POST /api/offers/:id/counter - either side proposes a new price
router.post('/:id/counter', wrap(async (req, res) => { // client or mechanic
  const user = req.session.user; // who is asking
  const o = await offerForUser(toInt(req.params.id), user); // permission check
  if (o.status !== 'pending' || o.request_status !== 'open') throw httpError(409, 'This offer is closed.'); // only open bargaining
  const side = user.role === 'client' ? 'client' : 'mechanic'; // who is countering
  if (o.last_by === side) throw httpError(409, 'Wait for the other side to answer your last price.'); // take turns
  const price = toInt(req.body.price); // new price
  if (!price || price < 100 || price > 1000000) throw httpError(400, 'Enter a price between Rs. 100 and Rs. 1,000,000'); // price out of range
  await pool.query('UPDATE offers SET price = $1, last_by = $2, updated_at = NOW() WHERE id = $3', [price, side, o.id]); // save
  emitTo([o.client_id, o.mechanic_id], 'offer:updated', { offer_id: o.id, request_id: o.request_id }); // tell both sides
  res.json({ price, last_by: side }); // confirm
}));

// GET /api/offers/:id/messages - chat history
router.get('/:id/messages', wrap(async (req, res) => { // client or mechanic
  const o = await offerForUser(toInt(req.params.id), req.session.user); // permission check
  const { rows } = await pool.query( // messages of this offer
    `SELECT m.id, m.body, m.created_at, m.sender_id, u.name AS sender_name, ${AVATAR_V('u.id')} AS sender_avatar_v
       FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.offer_id = $1 ORDER BY m.id`, [o.id]); // oldest first
  // The other person in this chat (for the chat header): the mechanic for a client, the client for a mechanic
  const peerId = req.session.user.id === o.client_id ? o.mechanic_id : o.client_id;
  const peer = (await pool.query(`SELECT id, name, role, ${AVATAR_V('id')} AS avatar_v FROM users WHERE id = $1`, [peerId])).rows[0] || null;
  const closed = o.status === 'rejected' || ['done', 'cancelled'].includes(o.request_status); // no new messages allowed
  res.json({ messages: rows, peer, closed }); // send them
}));

// POST /api/offers/:id/messages - send a chat message (max 500 characters)
router.post('/:id/messages', wrap(async (req, res) => { // client or mechanic
  const user = req.session.user; // who is sending
  const o = await offerForUser(toInt(req.params.id), user); // permission check
  if (o.status === 'rejected' || ['done', 'cancelled'].includes(o.request_status)) throw httpError(409, 'This chat is closed.'); // closed chats cannot get new messages
  const body = String(req.body.body || '').trim(); // message text
  if (!body || body.length > 500) throw httpError(400, 'Write a message of 1 to 500 characters'); // empty or too long
  const { rows } = await pool.query( // save the message
    'INSERT INTO messages (offer_id, sender_id, body) VALUES ($1, $2, $3) RETURNING id, body, created_at, sender_id', [o.id, user.id, body]); // save first
  const v = (await pool.query(`SELECT ${AVATAR_V('$1::int')} AS v`, [user.id])).rows[0].v; // sender's picture version
  const message = { ...rows[0], offer_id: o.id, sender_name: user.name, sender_avatar_v: v }; // what both screens show
  emitTo([o.client_id, o.mechanic_id], 'message:new', message); // then send it live to both sides
  res.status(201).json({ message }); // 201 = created
}));

// POST /api/offers/:id/accept - client accepts one offer, in one transaction
router.post('/:id/accept', requireRole('client'), wrap(async (req, res) => { // only clients
  const user = req.session.user; // who is accepting
  const offerId = toInt(req.params.id); // which offer
  const db = await pool.connect(); // one connection for the whole transaction
  let offer, others; // filled inside the transaction
  try { // start of the transaction block
    await db.query('BEGIN'); // start
    offer = (await db.query('SELECT * FROM offers WHERE id = $1', [offerId])).rows[0]; // the offer
    if (!offer) throw httpError(404, 'Offer not found'); // unknown offer
    const request = (await db.query('SELECT * FROM requests WHERE id = $1 FOR UPDATE', [offer.request_id])).rows[0]; // lock the request row
    if (request.client_id !== user.id) throw httpError(404, 'Offer not found'); // only the owner may accept
    if (request.status !== 'open') throw httpError(409, 'You already accepted an offer for this request.'); // still open?
    if (offer.status !== 'pending') throw httpError(409, 'This offer is no longer available.'); // already rejected or accepted
    await db.query("UPDATE offers SET status = 'accepted', updated_at = NOW() WHERE id = $1", [offer.id]); // accept this one
    others = (await db.query( // reject the others
      "UPDATE offers SET status = 'rejected', updated_at = NOW() WHERE request_id = $1 AND id <> $2 AND status = 'pending' RETURNING mechanic_id", // every other pending offer of this request
      [offer.request_id, offer.id])).rows; // reject all others
    await db.query( // give the job to this mechanic
      "UPDATE requests SET status = 'accepted', mechanic_id = $1, final_price = $2, updated_at = NOW() WHERE id = $3", // status, mechanic and agreed price
      [offer.mechanic_id, offer.price, offer.request_id]); // the job now belongs to this mechanic at this price
    const code = String(crypto.randomInt(0, 10000)).padStart(4, '0'); // random 4-digit arrival code, e.g. "0427"
    await db.query('INSERT INTO request_codes (request_id, arrival_code) VALUES ($1, $2)', [offer.request_id, code]); // only the client will see it
    await db.query('COMMIT'); // all or nothing
  } catch (err) { // any error
    await db.query('ROLLBACK'); // undo everything on any error
    throw err; // pass it on to wrap()
  } finally { // always runs
    db.release(); // return the connection
  }
  const data = { offer_id: offer.id, request_id: offer.request_id }; // event payload
  emitTo(offer.mechanic_id, 'offer:updated', { ...data, accepted: true }); // winner
  emitTo(others.map((o) => o.mechanic_id), 'offer:updated', data); // the rejected mechanics
  emitTo(user.id, 'job:status', { request_id: offer.request_id, status: 'accepted' }); // client's other tabs
  res.json({ status: 'accepted' }); // confirm
}));

module.exports = router; // mounted at /api/offers
