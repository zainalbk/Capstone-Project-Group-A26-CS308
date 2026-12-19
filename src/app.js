require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const authRoutes = require("./routes/auth");
const productRoutes = require("./routes/products");
const orderRoutes = require("./routes/orders");
const inventoryRoutes = require("./routes/inventory");
const financeRoutes = require("./routes/finance");
const aiRoutes = require("./routes/ai");
const storefrontRoutes = require("./routes/storefront");
const { getPaymentProofMode, isSupabaseStorageConfigured } = require("./storage");

const app = express();
const jwtSecret = process.env.JWT_SECRET || "";
if (Buffer.byteLength(jwtSecret, "utf8") < 32 || jwtSecret === "change-this-in-production") {
  throw new Error("JWT_SECRET harus diatur dengan rahasia acak minimal 32 byte sebelum server dijalankan.");
}
const allowedOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
if (allowedOrigins.includes("*")) {
  throw new Error("CORS_ORIGIN tidak boleh memakai wildcard; cantumkan origin tepercaya secara eksplisit.");
}
if (process.env.TRUST_PROXY) {
  const proxySetting = process.env.TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(proxySetting) ? Number(proxySetting) : proxySetting);
}
app.disable("x-powered-by");
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false }));
const supabaseOrigin = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : "";
const imageSources = ["'self'", supabaseOrigin, "data:", "blob:"].filter(Boolean).join(" ");
const connectSources = ["'self'", supabaseOrigin].filter(Boolean).join(" ");
app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src ${imageSources}; connect-src ${connectSources}; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin"
  });
  if (req.secure) res.set("Strict-Transport-Security", "max-age=31536000");
  next();
});
app.use((req, _res, next) => {
  const contentType = req.headers["content-type"] || "";
  if (!Buffer.isBuffer(req.body) || !/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return next();
  }
  if (req.body.length > 1024 * 1024) {
    return next(Object.assign(new Error("Request body exceeds 1 MB."), { status: 413 }));
  }
  if (req.body.length === 0) {
    req.body = {};
    return next();
  }
  try {
    req.body = JSON.parse(req.body.toString("utf8"));
  } catch (error) {
    error.status = 400;
    return next(error);
  }
  next();
});
const noStore = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));
if (!isSupabaseStorageConfigured()) {
  app.use("/uploads/storefront", express.static(storefrontRoutes.uploadDirectory));
}

app.get("/api-info", (_req, res) => {
  res.json({
    success: true,
    message: "Tewiwi Bakehouse Management API",
    data: {
      status: "running",
      health: "/health",
      documentation: "README.md"
    }
  });
});

app.get("/health", (_req, res) => {
  res.json({
    success: true,
    data: { status: "ok", payment_proof_mode: getPaymentProofMode() }
  });
});

app.use("/auth", noStore, authRoutes);
app.use("/products", noStore, productRoutes);
app.use("/storefront", noStore, storefrontRoutes.router);
app.use("/orders", noStore, orderRoutes);
app.use("/inventory", noStore, inventoryRoutes);
app.use("/finance", noStore, financeRoutes);
app.use("/ai", noStore, aiRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: "Endpoint tidak ditemukan", data: null });
});

app.use((error, _req, res, _next) => {
  const status = Number(error.status);
  const isClientError = status >= 400 && status < 500;
  if (!isClientError) console.error(error);
  res.status(isClientError ? status : 500).json({
    success: false,
    message: isClientError ? error.message : "Terjadi kesalahan internal",
    data: isClientError ? error.data || null : null
  });
});

module.exports = app;
