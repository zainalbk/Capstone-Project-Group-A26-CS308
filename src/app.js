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

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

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
  res.json({ success: true, data: { status: "ok" } });
});

app.use("/auth", authRoutes);
app.use("/products", productRoutes);
app.use("/orders", orderRoutes);
app.use("/inventory", inventoryRoutes);
app.use("/finance", financeRoutes);
app.use("/ai", aiRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: "Endpoint tidak ditemukan", data: null });
});

app.use((error, _req, res, _next) => {
  const status = error.status || 500;
  res.status(status).json({
    success: false,
    message: error.message || "Terjadi kesalahan internal",
    data: error.data || null
  });
});

module.exports = app;
