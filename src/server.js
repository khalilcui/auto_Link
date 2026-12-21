// Auto Link - the normal web server (used by "npm start" on your computer or on hosts like Render).
// It runs the Express app from app.js on one HTTP server and starts Socket.IO on the same server for live updates.
// On Vercel this file is not used: api/index.js exports the app instead.
const http = require('http'); // plain HTTP server shared by Express and Socket.IO
const config = require('./config'); // settings from environment variables
const { app, sessionMiddleware } = require('./app'); // the Express application
const socket = require('./socket'); // live updates

const PORT = config.port; // PORT from the environment, or 3000
const server = http.createServer(app); // one server for pages, API and sockets
socket.init(server, sessionMiddleware); // start Socket.IO with the shared session
server.listen(PORT, () => console.log(`Auto Link running on port ${PORT}`)); // start listening
