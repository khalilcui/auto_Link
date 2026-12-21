// Values shared by several route files.
// PARTS must match the CHECK constraint on requests.part in db/schema.sql.

const PARTS = ['engine', 'battery', 'ac', 'tyres', 'brakes', 'paint', 'lights']; // parts a client can choose

// Human-friendly names for messages
const PART_LABELS = { engine: 'Engine', battery: 'Battery', ac: 'AC', tyres: 'Tyres', brakes: 'Brakes', paint: 'Paint and body', lights: 'Lights' }; // used in messages

// Request statuses in which a job is still running (not finished or cancelled)
const ACTIVE_JOB = ['accepted', 'on_the_way', 'in_progress']; // accepted until done

module.exports = { PARTS, PART_LABELS, ACTIVE_JOB }; // export for the routes
