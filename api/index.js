// Vercel entry point: Vercel runs this file as a serverless function for every request (see vercel.json).
// It only exports the Express app; Vercel starts and stops it, so there is no server.listen() and no Socket.IO here.
module.exports = require('../src/app').app; // the same app that "npm start" runs
