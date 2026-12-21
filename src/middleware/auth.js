// Role protection: each user may open only their own dashboard and API routes.
// Pages redirect to the login page; API routes answer with a JSON error instead.

// The dashboard address for a role, e.g. "client" -> "/client"
function dashboardFor(role) { // used after login and for wrong-role redirects
  return `/${role}`; // dashboards live at /client, /mechanic and /admin
}

// Allow only logged-in users with one of the given roles
function requireRole(...roles) { // e.g. requireRole("client")
  return (req, res, next) => { // the middleware Express runs
    const user = req.session.user; // set at login, stored in PostgreSQL
    const isApi = req.originalUrl.startsWith('/api'); // API calls get JSON, pages get redirects
    if (!user) { // nobody is logged in
      if (isApi) return res.status(401).json({ error: 'Please log in first' }); // not logged in
      // Log in first, then come back to this exact page (for example /client?part=engine)
      return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)); // go to login, then come back
    }
    if (!roles.includes(user.role)) { // logged in with another role
      if (isApi) return res.status(403).json({ error: 'You are not allowed to do this' }); // wrong role
      return res.redirect(dashboardFor(user.role)); // send them to their own dashboard
    }
    next(); // right role: continue
  };
}

module.exports = { requireRole, dashboardFor }; // used by server.js and the route files
