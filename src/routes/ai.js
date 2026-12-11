const express = require("express");
const { z } = require("zod");
const { all, get } = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

async function callAi(url, apiKey, payload) {
  if (!url) return null;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Number(process.env.AI_REQUEST_TIMEOUT_MS || 5000)
  );
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`AI service returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

router.get("/sales-history", async (req, res, next) => {
  try {
    const start = req.query.start_date;
    const end = req.query.end_date;
    const filters = [];
    const params = [];
    if (start) { filters.push("o.order_date>=?"); params.push(start); }
    if (end) { filters.push("o.order_date<=?"); params.push(end); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const rows = await all(
      `SELECT o.order_date,o.delivery_date,o.status,o.total_price,oi.product_id,p.name AS product_name,
              oi.quantity,oi.unit_price,oi.subtotal
       FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN products p ON p.id=oi.product_id
       ${where} ORDER BY o.order_date`,
      params
    );
    res.json({ success: true, message: "Data historis untuk model AI", data: rows });
  } catch (error) { next(error); }
});

router.post("/predictions", async (req, res, next) => {
  try {
    const body = z.object({
      delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      products: z.array(z.object({ product_id: z.number().int(), name: z.string().optional() })).optional()
    }).parse(req.body);
    const payload = { delivery_date: body.delivery_date, products: body.products || null };
    const response = await callAi(process.env.ML_API_URL, process.env.ML_API_KEY, payload);
    if (!response) {
      return res.status(503).json({
        success: false,
        message: "Layanan prediksi belum dikonfigurasi",
        data: null
      });
    }
    res.json({ success: true, message: "Prediksi penjualan diterima", data: response });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    else if (error.name === "AbortError") error.status = 504;
    next(error);
  }
});

router.post("/insights", async (req, res, next) => {
  try {
    const body = z.object({ period: z.string().optional(), context: z.record(z.any()).optional() }).parse(req.body);
    const lowStock = await all(
      "SELECT name,stock,minimum_stock,unit FROM ingredients WHERE status='ACTIVE' AND stock<=minimum_stock"
    );
    const sales = await get("SELECT COALESCE(SUM(total_revenue),0) AS total FROM sales_records");
    const payload = { period: body.period || "current", context: body.context || {}, low_stock: lowStock, revenue: sales.total };
    const response = await callAi(process.env.GENAI_API_URL, process.env.GENAI_API_KEY, payload);
    if (!response) {
      return res.json({
        success: true,
        message: "Fallback rekomendasi operasional",
        data: {
          summary: lowStock.length
            ? `${lowStock.length} bahan baku berada pada atau di bawah stok minimum.`
            : "Stok bahan baku saat ini berada di atas batas minimum.",
          recommendations: lowStock.map((item) => `Segera lakukan restok ${item.name} (${item.stock}/${item.minimum_stock} ${item.unit}).`)
        }
      });
    }
    res.json({ success: true, message: "Insight operasional diterima", data: response });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

module.exports = router;
