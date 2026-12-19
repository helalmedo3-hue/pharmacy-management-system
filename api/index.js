/* Vercel entry point. serverless-http turns the Express app into a handler
   without changing the app itself. */
const serverless = require("serverless-http");
const { app } = require("../src/app");

module.exports = serverless(app);
