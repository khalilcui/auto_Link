// Run the database migrations, with: npm run db:migrate
// Runs every .sql file in db/migrations in name order (001_..., 002_...).
// The files only ADD things with IF NOT EXISTS: nothing is dropped, deleted or seeded, so running it again is safe.
// Uses DATABASE_URL or the DB_* values from .env (the same settings as the app).
require('dotenv').config(); // read DB settings from .env
const fs = require('fs'); // read the .sql files
const path = require('path'); // build file paths
const { Client } = require('pg'); // one PostgreSQL connection
const { dbSettings } = require('../src/config'); // same connection settings as the app

async function main() {
  const dir = path.join(__dirname, '..', 'db', 'migrations'); // folder with the migrations
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort(); // 001, 002, ...
  const db = new Client(dbSettings()); // connect to our database
  await db.connect();
  for (const file of files) { // run each file
    await db.query(fs.readFileSync(path.join(dir, file), 'utf8')); // CREATE ... IF NOT EXISTS
    console.log(`Ran ${file}`);
  }
  await db.end(); // close so the script ends
}

main().catch((err) => { // report errors clearly
  console.error('Migration failed:', err.message);
  process.exit(1);
});
