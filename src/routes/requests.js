// Requests API: clients post and follow repair requests; mechanics see open ones, send offers and move jobs forward.
// Permission rules: the exact address and arrival code go only to the right people,
// and every change checks the role, the owner and the current status on the server.

const express = require('express'); // web framework
const pool = require('../db'); // PostgreSQL pool
const { requireRole } = require('../middleware/auth'); // role check
const { wrap, httpError, toInt, toNumberIn } = require('../lib/http'); // helpers
const { PARTS, PART_LABELS, ACTIVE_JOB } = require('../lib/constants'); // shared lists
const { AVATAR_V } = require('../lib/avatar'); // picture version for links
const { roadKm, etaMinutes, roundKm } = require('../lib/geo'); // distance helpers
const { emitTo } = require('../socket'); // live updates

const router = express.Router(); // mini app for /api/requests

// Load a request with its private location, or throw 404
async function loadRequest(id) { // used by most routes below
  const { rows } = await pool.query( // one query with a JOIN
    `SELECT r.*, p.lat, p.lng, p.address, c.make, c.model, c.year
       FROM requests r JOIN request_private p ON p.request_id = r.id JOIN cars c ON c.id = r.car_id
      WHERE r.id = $1`, [id]); // request + location + car in one query
  if (!rows[0]) throw httpError(404, 'Request not found'); // unknown id
  return rows[0]; // the request row
}

// The mechanic's latest live position for a job, with distance and arrival time to the client
async function liveFor(r) { // r = request row with the client's lat/lng
  if (r.status !== 'on_the_way') return null; // only shared while he is driving
  const row = (await pool.query('SELECT lat, lng, updated_at FROM live_locations WHERE request_id = $1', [r.id])).rows[0]; // last saved position
  if (!row) return null; // he has not sent a position yet
  const km = roadKm(row.lat, row.lng, r.lat, r.lng); // rough road distance
  return { ...row, km: Math.round(km * 10) / 10, minutes: etaMinutes(km) }; // one decimal, e.g. 3.2 km
}

// Score offers: 35% rating + 25% experience + 25% price + 15% distance, each scaled 0 to 1
function scoreOffers(offers) { // called before sending offers to the client
  const open = offers.filter((o) => o.status !== 'rejected'); // only compare offers still in play
  const range = (key) => { // smallest and largest value of one field
    const values = open.map((o) => o[key]).filter((v) => v !== null); // values of that field, unknown ones removed
    return { min: Math.min(...values), max: Math.max(...values) }; // range used for scaling to 0..1
  };
  const exp = range('experience_years'), price = range('price'), km = range('km'), rating = range('rating_avg'); // ranges
  const up = (v, r) => (r.max === r.min ? 1 : (v - r.min) / (r.max - r.min)); // bigger is better (experience)
  const down = (v, r) => (v === null ? 0 : r.max === r.min ? 1 : (r.max - v) / (r.max - r.min)); // smaller is better (price, distance)
  for (const o of open) { // score every offer still in play
    o.score = 0.35 * (o.rating_avg / 5) + 0.25 * up(o.experience_years, exp) + 0.25 * down(o.price, price) + 0.15 * down(o.km, km); // weighted sum
    const reasons = []; // why this offer is good, in plain words
    if (o.experience_years === exp.max) reasons.push(`${o.experience_years} years experience`); // most experienced
    if (o.km !== null && o.km === km.min) reasons.push('closest to you'); // nearest
    if (o.price === price.min) reasons.push('lowest price'); // cheapest
    if (o.rating_avg > 0 && o.rating_avg === rating.max) reasons.push(`rated ${o.rating_avg.toFixed(1)}`); // best rated
    o.reason = reasons.slice(0, 2).join(', ') || `${o.experience_years} years experience`; // at most two reasons
  }
  const best = open.reduce((a, b) => (!a || b.score > a.score ? b : a), null); // highest score wins
  if (best && open.length > 1) best.best_match = true; // the tag only makes sense with 2+ offers
  return offers; // same array, now with score, reason and best_match
}

// POST /api/requests - client posts a request
router.post('/', requireRole('client'), wrap(async (req, res) => { // only clients may post
  const clientId = req.session.user.id; // logged-in client
  const b = req.body; // shorter name
  const carId = toInt(b.car_id); // which car
  const car = (await pool.query('SELECT id FROM cars WHERE id = $1 AND owner_id = $2', [carId, clientId])).rows[0]; // must be his own car
  if (!car) throw httpError(400, 'Choose one of your cars'); // not his car, or no car chosen
  if (!PARTS.includes(b.part)) throw httpError(400, 'Choose the part that needs work'); // known part only
  const description = String(b.description || '').trim(); // what is wrong
  if (description.length < 5 || description.length > 500) throw httpError(400, 'Describe the problem in 5 to 500 characters'); // too short or too long
  const price = toInt(b.offer_price); // client's offer in Rs.
  if (!price || price < 100 || price > 1000000) throw httpError(400, 'Offer a price between Rs. 100 and Rs. 1,000,000'); // price out of range
  const lat = toNumberIn(b.lat, -90, 90); // location
  const lng = toNumberIn(b.lng, -180, 180); // location longitude
  if (lat === null || lng === null) throw httpError(400, 'Set your location'); // both numbers are needed
  const address = String(b.address || '').trim(); // exact address
  if (address.length < 3 || address.length > 200) throw httpError(400, 'Type your address (3 to 200 characters)'); // address length check

  const db = await pool.connect(); // one connection for the transaction
  let request; // filled inside the transaction
  try { // start of the transaction block
    await db.query('BEGIN'); // both rows are saved, or neither
    request = (await db.query( // public request row
      'INSERT INTO requests (client_id, car_id, part, description, offer_price) VALUES ($1, $2, $3, $4, $5) RETURNING id, part, offer_price, status', // parameters only
      [clientId, carId, b.part, description, price])).rows[0]; // public part of the request
    await db.query('INSERT INTO request_private (request_id, lat, lng, address) VALUES ($1, $2, $3, $4)', [request.id, lat, lng, address]); // private part
    await db.query('COMMIT'); // save
  } catch (err) { // something failed
    await db.query('ROLLBACK'); // undo on any error
    throw err; // pass the error on to wrap()
  } finally { // always runs
    db.release(); // give the connection back to the pool
  }

  // Tell verified mechanics with this skill (saved first, then the event)
  const { rows } = await pool.query("SELECT user_id FROM mechanics WHERE status = 'verified' AND $1 = ANY(skills)", [b.part]); // verified mechanics with this skill
  emitTo(rows.map((r) => r.user_id), 'request:new', { id: request.id, part: PART_LABELS[b.part] }); // send the live event to each of them
  res.status(201).json({ request }); // 201 = created
}));

// GET /api/requests/mine - client's requests, newest first
router.get('/mine', requireRole('client'), wrap(async (req, res) => { // only clients
  const { rows } = await pool.query( // list query
    `SELECT r.id, r.part, r.description, r.offer_price, r.final_price, r.status, r.created_at,
            c.make, c.model, c.year, u.name AS mechanic_name,
            (SELECT COUNT(*)::int FROM offers o WHERE o.request_id = r.id AND o.status <> 'rejected') AS offers_count,
            EXISTS (SELECT 1 FROM reviews v WHERE v.request_id = r.id) AS reviewed
       FROM requests r JOIN cars c ON c.id = r.car_id LEFT JOIN users u ON u.id = r.mechanic_id
      WHERE r.client_id = $1 ORDER BY r.created_at DESC`, [req.session.user.id]); // own requests only
  res.json({ requests: rows }); // send the list
}));

// GET /api/requests/open - open requests matching a verified mechanic's skills, with rounded distance only
router.get('/open', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const id = req.session.user.id; // logged-in mechanic
  const me = (await pool.query( // his status, skills and workshop location
    'SELECT m.status, m.skills, p.lat, p.lng FROM mechanics m JOIN mechanic_private p ON p.user_id = m.user_id WHERE m.user_id = $1', [id])).rows[0]; // his skills and location
  if (!me || me.status !== 'verified') throw httpError(403, 'Requests appear after an admin verifies your profile.'); // only verified mechanics
  const { rows } = await pool.query( // open requests matching his skills
    `SELECT r.id, r.part, r.description, r.offer_price, r.created_at, c.make, c.model, c.year, p.lat, p.lng,
            o.id AS my_offer_id, o.price AS my_price, o.last_by AS my_last_by
       FROM requests r JOIN cars c ON c.id = r.car_id JOIN request_private p ON p.request_id = r.id
       LEFT JOIN offers o ON o.request_id = r.id AND o.mechanic_id = $1
      WHERE r.status = 'open' AND r.part = ANY($2) ORDER BY r.created_at DESC`, [id, me.skills]); // matching skills only
  const list = rows.map(({ lat, lng, ...r }) => { // drop exact lat/lng from the answer
    const km = roadKm(me.lat, me.lng, lat, lng); // distance from his workshop
    return { ...r, km: roundKm(km), minutes: etaMinutes(km) }; // rounded, never the address
  });
  res.json({ requests: list }); // send the list
}));

// GET /api/requests/:id - details for the owner client or the accepted mechanic
router.get('/:id', requireRole('client', 'mechanic'), wrap(async (req, res) => { // client or mechanic
  const user = req.session.user; // who asks
  const r = await loadRequest(toInt(req.params.id)); // the request
  const isOwner = user.role === 'client' && r.client_id === user.id; // the client who posted it
  const isMechanic = user.role === 'mechanic' && r.mechanic_id === user.id; // the accepted mechanic
  if (!isOwner && !isMechanic) throw httpError(404, 'Request not found'); // everyone else: pretend it does not exist

  const base = { id: r.id, part: r.part, description: r.description, offer_price: r.offer_price, final_price: r.final_price, // public fields of the request
    status: r.status, created_at: r.created_at, car: { make: r.make, model: r.model, year: r.year } }; // fields both may see

  if (isMechanic) { // the accepted mechanic gets the exact address
    const client = (await pool.query(`SELECT id, name, phone, ${AVATAR_V('id')} AS avatar_v FROM users WHERE id = $1`, [r.client_id])).rows[0]; // contact details
    return res.json({ request: { ...base, address: r.address, lat: r.lat, lng: r.lng, client, live: await liveFor(r) } }); // exact address and his live position, but no arrival code
  }

  // Owner: offers with mechanic info, distance and best match
  const offers = (await pool.query( // offers of this request
    `SELECT o.id, o.price, o.last_by, o.status, o.updated_at, u.id AS mechanic_id, u.name AS mechanic_name, ${AVATAR_V('u.id')} AS mechanic_avatar_v,
            m.experience_years, m.rating_avg, m.jobs_done, p.lat, p.lng
       FROM offers o JOIN users u ON u.id = o.mechanic_id JOIN mechanics m ON m.user_id = o.mechanic_id
       JOIN mechanic_private p ON p.user_id = o.mechanic_id
      WHERE o.request_id = $1 ORDER BY o.created_at`, [r.id])).rows.map(({ lat, lng, ...o }) => {
    const km = roadKm(r.lat, r.lng, lat, lng); // distance mechanic -> client
    return { ...o, rating_avg: Number(o.rating_avg), km: roundKm(km), minutes: etaMinutes(km) }; // never the mechanic's exact location
  });
  scoreOffers(offers); // add score, reason and best_match
  let code = null; // arrival code, only while the job is running
  if (ACTIVE_JOB.includes(r.status)) code = (await pool.query('SELECT arrival_code FROM request_codes WHERE request_id = $1', [r.id])).rows[0]?.arrival_code || null; // code only while the job is running
  let mechanic = null; // accepted mechanic's contact
  if (r.mechanic_id) mechanic = (await pool.query(`SELECT u.id, u.name, u.phone, m.rating_avg, ${AVATAR_V('u.id')} AS avatar_v FROM users u JOIN mechanics m ON m.user_id = u.id WHERE u.id = $1`, [r.mechanic_id])).rows[0]; // accepted mechanic's name and phone
  const review = (await pool.query('SELECT stars, comment FROM reviews WHERE request_id = $1', [r.id])).rows[0] || null; // review if given
  res.json({ request: { ...base, address: r.address, lat: r.lat, lng: r.lng, offers, arrival_code: code, mechanic, review, live: await liveFor(r) } }); // everything for the owner
}));

// POST /api/requests/:id/offers - a verified mechanic sends a price
router.post('/:id/offers', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const id = req.session.user.id; // the mechanic
  const me = (await pool.query('SELECT status, skills FROM mechanics WHERE user_id = $1', [id])).rows[0]; // his status
  if (!me || me.status !== 'verified') throw httpError(403, 'Only verified mechanics can send offers.'); // pending or rejected mechanics cannot offer
  const r = await loadRequest(toInt(req.params.id)); // the request
  if (r.status !== 'open') throw httpError(409, 'This request is no longer open.'); // already taken or cancelled
  if (!me.skills.includes(r.part)) throw httpError(403, 'This request does not match your skills.'); // skill check
  const price = toInt(req.body.price); // his price
  if (!price || price < 100 || price > 1000000) throw httpError(400, 'Enter a price between Rs. 100 and Rs. 1,000,000'); // price out of range
  const { rows } = await pool.query( // insert the offer
    `INSERT INTO offers (request_id, mechanic_id, price, last_by) VALUES ($1, $2, $3, 'mechanic')
     ON CONFLICT (request_id, mechanic_id) DO NOTHING RETURNING id, price, last_by, status`, [r.id, id, price]); // one offer per mechanic
  if (!rows[0]) throw httpError(409, 'You already sent an offer. Use counter-offer to change it.'); // nothing inserted = he already offered
  emitTo(r.client_id, 'offer:new', { request_id: r.id, offer_id: rows[0].id }); // tell the client live
  res.status(201).json({ offer: rows[0] }); // 201 = created
}));

// Load a request for its accepted mechanic, checking the status, or throw
async function jobForMechanic(req, allowed) { // shared by start, arrive and finish
  const r = await loadRequest(toInt(req.params.id)); // the request
  if (r.mechanic_id !== req.session.user.id) throw httpError(404, 'Job not found'); // only the accepted mechanic
  if (!allowed.includes(r.status)) throw httpError(409, 'This step is not possible right now.'); // wrong order of steps
  return r; // the checked request
}

// POST /api/requests/:id/start - mechanic presses "On my way"
router.post('/:id/start', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const r = await jobForMechanic(req, ['accepted']); // only right after acceptance
  await pool.query("UPDATE requests SET status = 'on_the_way', updated_at = NOW() WHERE id = $1", [r.id]); // save first
  emitTo([r.client_id, r.mechanic_id], 'job:status', { request_id: r.id, status: 'on_the_way' }); // then tell both
  res.json({ status: 'on_the_way' }); // confirm the new status
}));

// POST /api/requests/:id/location - the mechanic's live position while "On my way" (saved at most every 10 seconds)
router.post('/:id/location', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const r = await jobForMechanic(req, ['on_the_way']); // only his own job, only while driving
  const lat = toNumberIn(req.body.lat, -90, 90); // new latitude
  const lng = toNumberIn(req.body.lng, -180, 180); // new longitude
  if (lat === null || lng === null) throw httpError(400, 'Send a valid position'); // both numbers are needed
  const { rowCount } = await pool.query( // save, but ignore updates that come too fast
    `INSERT INTO live_locations (request_id, lat, lng) VALUES ($1, $2, $3)
     ON CONFLICT (request_id) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = NOW()
     WHERE live_locations.updated_at < NOW() - INTERVAL '9 seconds'`, [r.id, lat, lng]); // one row per job, at most every ~10 s
  if (!rowCount) return res.json({ saved: false }); // too soon after the last save: nothing changed
  const km = roadKm(lat, lng, r.lat, r.lng); // distance to the client
  const live = { lat, lng, updated_at: new Date(), km: Math.round(km * 10) / 10, minutes: etaMinutes(km) }; // what both maps show
  emitTo([r.client_id, r.mechanic_id], 'job:location', { request_id: r.id, ...live }); // saved first, then sent live
  res.json({ saved: true, live }); // confirm
}));

// POST /api/requests/:id/arrive - mechanic types the client's 4-digit code (5 wrong tries allowed)
router.post('/:id/arrive', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const r = await jobForMechanic(req, ['accepted', 'on_the_way']); // must not have arrived yet
  const code = String(req.body.code || '').trim(); // what the mechanic typed
  const db = await pool.connect(); // transaction so two quick tries cannot both pass
  try { // start of the transaction block
    await db.query('BEGIN'); // begin the transaction
    const row = (await db.query('SELECT arrival_code, failed_attempts FROM request_codes WHERE request_id = $1 FOR UPDATE', [r.id])).rows[0]; // lock the code row
    if (row.failed_attempts >= 5) throw httpError(429, 'Too many wrong codes. Ask the client to call you.'); // locked
    if (code !== row.arrival_code) { // wrong code
      await db.query('UPDATE request_codes SET failed_attempts = failed_attempts + 1 WHERE request_id = $1', [r.id]); // count the mistake
      await db.query('COMMIT'); // save the counter before the error
      const left = 4 - row.failed_attempts; // tries remaining after this one
      throw httpError(400, left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong code. No tries left.'); // tell how many tries are left
    }
    await db.query("UPDATE requests SET status = 'in_progress', updated_at = NOW() WHERE id = $1", [r.id]); // arrived, work starts
    await db.query('DELETE FROM live_locations WHERE request_id = $1', [r.id]); // he arrived: stop keeping his position
    await db.query('COMMIT'); // save the new status
  } catch (err) { // any error
    await db.query('ROLLBACK').catch(() => {}); // harmless if already committed
    throw err; // pass it on
  } finally { // always runs
    db.release(); // return the connection
  }
  emitTo([r.client_id, r.mechanic_id], 'job:status', { request_id: r.id, status: 'in_progress' }); // tell both sides
  res.json({ status: 'in_progress' }); // confirm
}));

// POST /api/requests/:id/finish - "Work finished, cash received"
router.post('/:id/finish', requireRole('mechanic'), wrap(async (req, res) => { // only mechanics
  const r = await jobForMechanic(req, ['in_progress']); // only after arrival
  await pool.query("UPDATE requests SET status = 'done', updated_at = NOW() WHERE id = $1", [r.id]); // job done
  await pool.query('UPDATE mechanics SET jobs_done = jobs_done + 1 WHERE user_id = $1', [r.mechanic_id]); // count the job
  emitTo([r.client_id, r.mechanic_id], 'job:status', { request_id: r.id, status: 'done' }); // tell both sides
  res.json({ status: 'done' }); // confirm
}));

// POST /api/requests/:id/cancel - client cancels before the mechanic arrives
router.post('/:id/cancel', requireRole('client'), wrap(async (req, res) => { // only clients
  const r = await loadRequest(toInt(req.params.id)); // the request
  if (r.client_id !== req.session.user.id) throw httpError(404, 'Request not found'); // owner only
  if (!['open', 'accepted', 'on_the_way'].includes(r.status)) throw httpError(409, 'This request can no longer be cancelled.'); // too late to cancel
  await pool.query("UPDATE requests SET status = 'cancelled', updated_at = NOW() WHERE id = $1", [r.id]); // cancel
  await pool.query('DELETE FROM live_locations WHERE request_id = $1', [r.id]); // stop keeping the mechanic's position
  await pool.query("UPDATE offers SET status = 'rejected', updated_at = NOW() WHERE request_id = $1 AND status = 'pending'", [r.id]); // close open offers
  const { rows } = await pool.query('SELECT mechanic_id FROM offers WHERE request_id = $1', [r.id]); // everyone who offered
  emitTo(rows.map((o) => o.mechanic_id), 'job:status', { request_id: r.id, status: 'cancelled' }); // tell every mechanic who offered
  res.json({ status: 'cancelled' }); // confirm
}));

// POST /api/requests/:id/review - client rates a finished job once (1-5 stars)
router.post('/:id/review', requireRole('client'), wrap(async (req, res) => { // only clients
  const r = await loadRequest(toInt(req.params.id)); // the request
  if (r.client_id !== req.session.user.id) throw httpError(404, 'Request not found'); // owner only
  if (r.status !== 'done') throw httpError(409, 'You can rate the job after it is finished.'); // only finished jobs
  const stars = toInt(req.body.stars); // 1 to 5
  if (!stars || stars < 1 || stars > 5) throw httpError(400, 'Choose 1 to 5 stars'); // stars out of range
  const comment = String(req.body.comment || '').trim().slice(0, 500); // optional comment
  const { rowCount } = await pool.query( // insert the review
    `INSERT INTO reviews (request_id, client_id, mechanic_id, stars, comment) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (request_id) DO NOTHING`, [r.id, r.client_id, r.mechanic_id, stars, comment]); // only one review
  if (!rowCount) throw httpError(409, 'You already rated this job.'); // nothing inserted = already rated
  await pool.query( // recalculate the average rating
    'UPDATE mechanics SET rating_avg = (SELECT ROUND(AVG(stars), 2) FROM reviews WHERE mechanic_id = $1) WHERE user_id = $1', [r.mechanic_id]); // new average
  emitTo(r.mechanic_id, 'review:new', { request_id: r.id, stars }); // tell the mechanic live
  res.status(201).json({ ok: true }); // 201 = created
}));

module.exports = router; // mounted at /api/requests
