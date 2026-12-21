// Live updates with Socket.IO.
// Each logged-in user joins only their own room "user:<id>", so nobody can listen to someone else's events.
// Routes save to the database first, then call emitTo() to tell the right users.

const { Server } = require('socket.io'); // Socket.IO server class
const { isAllowedOrigin } = require('./config'); // same Origin rule as the API

let io = null; // the Socket.IO server, created in init()

// Start Socket.IO on the same HTTP server and share the Express login session with it
function init(httpServer, sessionMiddleware) { // called once from server.js
  io = new Server(httpServer, { // Socket.IO on our HTTP server
    // Only accept connections from this website (same Origin check as the API)
    allowRequest: (req, callback) => { // runs before each connection
      const origin = req.headers.origin; // the page that opened the socket
      const ok = !origin || isAllowedOrigin(origin, req.headers.host); // same site only (no Origin = not a browser page)
      callback(null, ok); // true = allow, false = refuse
    },
  });
  io.engine.use(sessionMiddleware); // read the same session cookie as Express
  io.use((socket, next) => { // runs for each new socket
    const user = socket.request.session && socket.request.session.user; // who is logged in
    if (!user) return next(new Error('Please log in')); // refuse sockets without a login
    socket.data.user = user; // remember the user on this socket
    next(); // accept the connection
  });
  io.on('connection', (socket) => { // a socket connected
    socket.join(`user:${socket.data.user.id}`); // private room for this user only
  });
}

// Send an event to one user id or a list of user ids
function emitTo(userIds, event, data = {}) { // called by the routes after saving
  if (!io) return; // Socket.IO not started (for example in a script)
  for (const id of [].concat(userIds)) io.to(`user:${id}`).emit(event, data); // one emit per user room
}

module.exports = { init, emitTo }; // used by server.js and the routes
