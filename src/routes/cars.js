// Cars API: a client lists and adds their own cars.
// Every query filters by owner_id = the logged-in user, so nobody sees someone else's cars.

const express = require('express'); // web framework
const pool = require('../db'); // PostgreSQL connection pool
const { requireRole } = require('../middleware/auth'); // role check
const { wrap, httpError, toInt } = require('../lib/http'); // error helpers

const router = express.Router(); // a mini app for /api/cars
router.use(requireRole('client')); // only clients have cars

// GET /api/cars - the client's own cars, newest first
router.get('/', wrap(async (req, res) => { // list cars
  const { rows } = await pool.query('SELECT id, make, model, year FROM cars WHERE owner_id = $1 ORDER BY id DESC', [req.session.user.id]); // own cars only
  res.json({ cars: rows }); // send the list
}));

// POST /api/cars - add a car { make, model, year }
router.post('/', wrap(async (req, res) => { // add a car
  const make = String(req.body.make || '').trim(); // e.g. Toyota
  const model = String(req.body.model || '').trim(); // e.g. Corolla
  const year = toInt(req.body.year); // e.g. 2018
  const maxYear = new Date().getFullYear() + 1; // next year's models are allowed
  if (!make || make.length > 40) throw httpError(400, 'Enter the make, for example Toyota'); // validate make
  if (!model || model.length > 40) throw httpError(400, 'Enter the model, for example Corolla'); // validate model
  if (!year || year < 1960 || year > maxYear) throw httpError(400, `Enter a year between 1960 and ${maxYear}`); // validate year
  const { rows } = await pool.query( // insert the car
    'INSERT INTO cars (owner_id, make, model, year) VALUES ($1, $2, $3, $4) RETURNING id, make, model, year', // parameters, never string joins
    [req.session.user.id, make, model, year] // values for $1..$4
  );
  res.status(201).json({ car: rows[0] }); // 201 = created
}));

module.exports = router; // mounted at /api/cars in server.js
