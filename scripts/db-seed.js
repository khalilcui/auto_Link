// Demo data: one client with a car and two verified mechanics near Wah Cantt.
// Safe to run again: accounts are updated, not duplicated. Run with: npm run db:seed
// Demo password for all three accounts: Demo12345 (made-up CNIC numbers only).

require('dotenv').config(); // read DB settings from .env
const bcrypt = require('bcryptjs'); // hash the demo password
const pool = require('../src/db'); // PostgreSQL pool

const PASSWORD = 'Demo12345'; // shared demo password (8+ characters)

// Insert a user, or update the existing one with the same email; returns the id
async function upsertUser(name, email, phone, role, hash) { // used for the three demo accounts
  const { rows } = await pool.query( // insert or update by email
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, password_hash = EXCLUDED.password_hash
     RETURNING id`, [name, email, phone, hash, role]); // parameters only
  return rows[0].id; // the user id
}

// Create or update a verified mechanic with skills and a workshop location
async function upsertMechanic(id, m) { // used for both mechanics
  await pool.query( // public profile, verified
    `INSERT INTO mechanics (user_id, skills, experience_years, base_rate, bio, is_online, status, rating_avg, jobs_done)
     VALUES ($1, $2, $3, $4, $5, TRUE, 'verified', $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET skills = $2, experience_years = $3, base_rate = $4, bio = $5, is_online = TRUE,
       status = 'verified', rating_avg = $6, jobs_done = $7`,
    [id, m.skills, m.experience, m.rate, m.bio, m.rating, m.jobs]); // public profile
  await pool.query( // private data
    `INSERT INTO mechanic_private (user_id, cnic, lat, lng, area) VALUES ($1, '00000-0000000-0', $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET cnic = '00000-0000000-0', lat = $2, lng = $3, area = $4`,
    [id, m.lat, m.lng, m.area]); // private data with a made-up CNIC
}

async function main() { // the seeding steps
  const hash = await bcrypt.hash(PASSWORD, 10); // same hash cost as real accounts
  const clientId = await upsertUser('Ali Raza', 'client@autolink.demo', '0300-0000001', 'client', hash); // demo client
  const hasCar = await pool.query('SELECT 1 FROM cars WHERE owner_id = $1', [clientId]); // give him one car once
  if (!hasCar.rowCount) await pool.query("INSERT INTO cars (owner_id, make, model, year) VALUES ($1, 'Toyota', 'Corolla', 2018)", [clientId]); // one Toyota Corolla

  const m1 = await upsertUser('Usman Auto Works', 'mechanic1@autolink.demo', '0300-0000002', 'mechanic', hash); // first mechanic
  await upsertMechanic(m1, { skills: ['engine', 'battery', 'ac', 'lights'], experience: 8, rate: 1200, bio: 'Engine and AC specialist in Wah Cantt.', // skills, rate and location
    rating: 4.7, jobs: 42, lat: 33.7795, lng: 72.7285, area: 'Wah Cantt, Lalarukh' }); // rating, jobs and workshop near Wah Cantt
  const m2 = await upsertUser('Bilal Motors', 'mechanic2@autolink.demo', '0300-0000003', 'mechanic', hash); // second mechanic
  await upsertMechanic(m2, { skills: ['engine', 'tyres', 'brakes', 'paint', 'battery'], experience: 4, rate: 900, bio: 'Tyres, brakes and quick repairs.', // different skills
    rating: 4.3, jobs: 17, lat: 33.7512, lng: 72.7801, area: 'Taxila, near GT Road' }); // workshop in Taxila

  console.log('Demo data ready. Password for all: ' + PASSWORD); // print the logins
  console.log('  client@autolink.demo     (client, Toyota Corolla 2018)'); // client login
  console.log('  mechanic1@autolink.demo  (verified, 8 years, Wah Cantt)'); // first mechanic login
  console.log('  mechanic2@autolink.demo  (verified, 4 years, Taxila)'); // second mechanic login
  await pool.end(); // close connections so the script ends
}

main().catch(async (err) => { // run it and handle errors
  console.error('Seeding failed:', err.message); // show what went wrong
  await pool.end(); // close connections
  process.exit(1); // non-zero exit = failure
});
