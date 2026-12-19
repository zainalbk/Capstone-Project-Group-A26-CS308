const serverless = require("serverless-http");
const app = require("../../src/app");

const functionPrefix = "/.netlify/functions/api";
const proxy = serverless(app, { binary: ["image/*", "application/pdf"] });

function normalizePath(pathname = "/") {
  return pathname.startsWith(functionPrefix)
    ? pathname.slice(functionPrefix.length) || "/"
    : pathname;
}

function isFetchRequest(request) {
  return typeof request?.url === "string"
    && typeof request.method === "string"
    && typeof request.headers?.entries === "function"
    && typeof request.text === "function";
}

async function handleFetchRequest(request, context = {}) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers.entries());
  const result = await proxy({
    version: "2.0",
    rawPath: normalizePath(url.pathname),
    rawQueryString: url.search.slice(1),
    headers,
    body: await request.text(),
    isBase64Encoded: false,
    requestContext: {
      http: {
        method: request.method,
        sourceIp: context.ip || request.headers.get("x-nf-client-connection-ip") || "127.0.0.1"
      }
    }
  }, context);
  const responseHeaders = new Headers(result.headers);
  for (const cookie of result.cookies || []) responseHeaders.append("set-cookie", cookie);
  const responseBody = result.isBase64Encoded
    ? Buffer.from(result.body || "", "base64")
    : result.body || null;

  return new Response([204, 205, 304].includes(result.statusCode) ? null : responseBody, {
    status: result.statusCode,
    headers: responseHeaders
  });
}

exports.handler = (event, context = {}) => {
  if (isFetchRequest(event)) return handleFetchRequest(event, context);
  return proxy({ ...event, path: normalizePath(event.path) }, context);
};
