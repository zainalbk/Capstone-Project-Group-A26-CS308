const serverless = require("serverless-http");
const app = require("../../src/app");

const functionPrefix = "/.netlify/functions/api";
const proxy = serverless(app, { binary: ["image/*", "application/pdf"] });

exports.handler = (event, context) => {
  const routePath = event.path?.startsWith(functionPrefix)
    ? event.path.slice(functionPrefix.length) || "/"
    : event.path;
  return proxy({ ...event, path: routePath }, context);
};
