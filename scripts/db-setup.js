// Database setup, run with: npm run db:setup
// Creates the "autolink" database if it is missing (local computer only), then runs db/schema.sql, then creates the admin account.
// Safe to run again: nothing is dropped and existing accounts are kept.
require('dotenv').config(); // read DB_* and ADMIN_* values from .env
const fs = require('fs'); // read schema.sql
const path = require('path'); // build the path to schema.sql
const { Client } = require('pg'); // a single PostgreSQL connection (enough for a script)
const bcrypt = require('bcryptjs'); // hash the admin password
const { dbSettings } = require('../src/config'); // DATABASE_URL or DB_* values from the environment

const dbName = process.env.DB_NAME || 'autolink'; // our database name (local setup only)

// Connect to the built-in "postgres" database and create ours if it is missing
async function createDatabase() { // used only on the local computer
  const admin = new Client(dbSettings('postgres')); // the built-in database always exists
  await admin.connect(); // open the connection
  const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]); // does our database exist?
  if (found.rowCount === 0) { // not found
    await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`); // names cannot be parameters, so quotes are removed first
    console.log(`Created database "${dbName}"`); // report
  } else { // database exists
    console.log(`Database "${dbName}" already exists`); // nothing to do
  }
  await admin.end(); // close this connection
}

async function main() { // the three setup steps
  // 1. Create the database if it does not exist (on a host, DATABASE_URL already points to a ready database)
  if (!process.env.DATABASE_URL) await createDatabase(); // local computer only

  // 2. Create the tables
  const db = new Client(dbSettings()); // now connect to our own database
  await db.connect(); // open the connection
  await db.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8')); // run every CREATE ... IF NOT EXISTS
  console.log('Tables ready'); // report

  // 3. Create the admin account if missing
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase(); // admin email from .env
  const password = process.env.ADMIN_PASSWORD; // admin password from .env
  if (!email || !password) throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env'); // both are needed
  const exists = await db.query('SELECT id FROM users WHERE email = $1', [email]); // already there?
  if (exists.rowCount === 0) { // no admin yet
    const hash = await bcrypt.hash(password, 10); // never store the plain password
    await db.query( // insert the admin
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)', // parameters only
      [process.env.ADMIN_NAME || 'Admin', email, hash, 'admin'] // the only way to create an admin
    );
    console.log(`Admin account created: ${email}`); // report
  } else { // admin exists
    console.log(`Admin account already exists: ${email}`); // keep the existing admin
  }
  await db.end(); // close the connection so the script ends
}

main().catch((err) => { // run it and handle errors
  console.error('Database setup failed:', err.message); // e.g. wrong password in .env
  process.exit(1); // non-zero exit code = failure
});
