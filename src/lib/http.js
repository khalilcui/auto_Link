// Small helpers for route files: send errors in one format and catch async errors.
// Every error the API sends looks like { "error": "Clear message" }.

// Build an Error that carries an HTTP status code
function httpError(status, message) { // e.g. httpError(404, "Request not found")
  const err = new Error(message); // normal Error with our message
  err.status = status; // remember which status code to send
  return err; // the error with its status
}

// Wrap an async route so a thrown error goes to one place instead of crashing the server
function wrap(handler) { // used around every async route
  return (req, res) => { // a normal Express route handler
    Promise.resolve(handler(req, res)).catch((err) => { // run the handler and catch any error
      if (err.status) return res.status(err.status).json({ error: err.message }); // expected error, e.g. 400 or 403
      console.error('Server error:', err.message); // unexpected error: log it for the developer
      res.status(500).json({ error: 'Something went wrong on the server. Please try again.' }); // never leak details
    });
  };
}

// Read a whole number from a value, or return null if it is not one
function toInt(value) { // used for ids, prices and years
  const n = Number(value); // convert text like "1500" to a number
  return Number.isInteger(n) ? n : null; // only accept whole numbers
}

// Read a number in a range (for latitude/longitude), or null
function toNumberIn(value, min, max) { // used for latitude and longitude
  const n = Number(value); // convert to number
  return Number.isFinite(n) && n >= min && n <= max ? n : null; // reject NaN and out-of-range values
}

module.exports = { httpError, wrap, toInt, toNumberIn }; // used by every route file
