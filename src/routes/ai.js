const express = require("express");
const { z } = require("zod");
const { all, get } = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/status", async (req, res) => {
  res.json({
    success: true,
    message: "Status integrasi layanan AI",
    data: {
      ml: Boolean(process.env.ML_API_URL),
      genai: Boolean(process.env.GENAI_API_URL || process.env.GENAI_API_KEY),
      timeout_ms: Number(process.env.AI_REQUEST_TIMEOUT_MS || 5000)
    }
  });
});

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function nextScheduledDelivery() {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  const weekdays = [2, 5];
  let offset = 1;
  while (!weekdays.includes((date.getUTCDay() + offset) % 7)) offset++;
  date.setUTCDate(date.getUTCDate() + offset);
  return dateOnly(date);
}

function forecastFromHistory(products, historicalRows, deliveryDate) {
  const targetWeekday = new Date(`${deliveryDate}T00:00:00Z`).getUTCDay();
  const deliveryDates = [];
  const target = new Date(`${deliveryDate}T00:00:00Z`);
  for (let weeks = 12; weeks >= 1; weeks--) {
    const date = new Date(target);
    date.setUTCDate(date.getUTCDate() - weeks * 7);
    if (date.getUTCDay() === targetWeekday) deliveryDates.push(dateOnly(date));
  }

  const quantities = new Map();
  for (const row of historicalRows) {
    quantities.set(`${row.product_id}:${row.delivery_date}`, Number(row.quantity));
  }

  const predictions = products.map((product) => {
    const values = deliveryDates.map((date) => quantities.get(`${product.id}:${date}`) || 0);
    const count = values.length;
    const meanX = (count - 1) / 2;
    const meanY = values.reduce((sum, value) => sum + value, 0) / count;
    const denominator = values.reduce((sum, _value, index) => sum + (index - meanX) ** 2, 0);
    const slope = denominator
      ? values.reduce((sum, value, index) => sum + (index - meanX) * (value - meanY), 0) / denominator
      : 0;
    const predicted = Math.max(0, meanY + slope * (count - meanX));
    return {
      product_id: product.id,
      product_name: product.name,
      predicted_quantity: Math.round(predicted),
      historical_average: Math.round(meanY * 10) / 10,
      trend_per_week: Math.round(slope * 10) / 10
    };
  });

  return {
    delivery_date: deliveryDate,
    method: "weekday_linear_trend",
    training_dates: deliveryDates.length,
    history_available: historicalRows.length > 0,
    predictions,
    warning: historicalRows.length
      ? null
      : "Belum ada pesanan terkonfirmasi pada periode historis; prediksi awal bernilai nol."
  };
}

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

async function callOpenAi(apiKey, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Number(process.env.AI_REQUEST_TIMEOUT_MS || 5000)
  );
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: process.env.GENAI_MODEL || "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Bertindaklah sebagai asisten operasional toko roti. Berikan ringkasan singkat dan rekomendasi praktis hanya berdasarkan data yang diberikan. Balas dalam Bahasa Indonesia sebagai JSON dengan properti summary (string) dan recommendations (array string). Jangan mengarang data."
          },
          { role: "user", content: JSON.stringify(payload) }
        ]
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`OpenAI API returned HTTP ${response.status}`);
    const result = await response.json();
    const content = result.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("OpenAI returned no insight content.");

    let insight;
    try {
      insight = JSON.parse(content);
    } catch {
      throw new Error("OpenAI returned invalid JSON for operational insights.");
    }
    if (
      typeof insight.summary !== "string" ||
      !Array.isArray(insight.recommendations) ||
      insight.recommendations.some((item) => typeof item !== "string")
    ) {
      throw new Error("OpenAI returned insights in an unsupported format.");
    }
    return insight;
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
      ${where ? `${where} AND` : "WHERE"} o.status IN ('confirmed','completed')
      ORDER BY o.order_date`,
      params
    );
    res.json({ success: true, message: "Data historis untuk model AI", data: rows });
  } catch (error) { next(error); }
});

router.post("/predictions", async (req, res, next) => {
  try {
    const body = z.object({
      delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      products: z.array(z.object({ product_id: z.number().int().positive(), name: z.string().optional() })).optional()
    }).parse(req.body);
    const deliveryDate = body.delivery_date || nextScheduledDelivery();
    const payload = { delivery_date: deliveryDate, products: body.products || null };
    const response = await callAi(process.env.ML_API_URL, process.env.ML_API_KEY, payload);
    if (response) {
      return res.json({
        success: true,
        message: "Prediksi penjualan diterima dari layanan ML",
        data: { ...response, source: "ai" }
      });
    }

    const targetWeekday = new Date(`${deliveryDate}T00:00:00Z`).getUTCDay();
    const historyStart = new Date(`${deliveryDate}T00:00:00Z`);
    historyStart.setUTCDate(historyStart.getUTCDate() - 84);
    const products = await all(
      "SELECT id,name FROM products WHERE status='ACTIVE' ORDER BY name"
    );
    const selectedIds = body.products ? new Set(body.products.map((item) => item.product_id)) : null;
    const selectedProducts = selectedIds ? products.filter((item) => selectedIds.has(item.id)) : products;
    const history = await all(
      `SELECT oi.product_id,o.delivery_date,SUM(oi.quantity) AS quantity
       FROM orders o JOIN order_items oi ON oi.order_id=o.id
       WHERE o.status IN ('confirmed','completed') AND o.delivery_date>=? AND o.delivery_date<?
         AND CAST(strftime('%w',o.delivery_date) AS INTEGER)=?
       GROUP BY oi.product_id,o.delivery_date`,
      [dateOnly(historyStart), deliveryDate, targetWeekday]
    );
    res.json({
      success: true,
      message: "Prediksi baseline statistik dari histori lokal",
      data: { ...forecastFromHistory(selectedProducts, history, deliveryDate), source: "baseline" }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    else if (error.name === "AbortError") error.status = 504;
    next(error);
  }
});

router.post("/insights", async (req, res, next) => {
  try {
    const body = z.object({ period: z.string().max(100).optional(), context: z.record(z.string(), z.any()).optional() }).parse(req.body);
    const lowStock = await all(
      "SELECT name,stock,minimum_stock,unit FROM ingredients WHERE status='ACTIVE' AND stock<=minimum_stock"
    );
    const sales = await get("SELECT COALESCE(SUM(total_revenue),0) AS total FROM sales_records");
    const upcoming = await all(
      `SELECT status,COUNT(*) AS order_count,COALESCE(SUM(total_price),0) AS order_value
       FROM orders WHERE delivery_date>=? AND status IN ('pending','confirmed')
       GROUP BY status`,
      [dateOnly(new Date())]
    );
    const nextDeliveryOrders = await all(
      `SELECT COUNT(DISTINCT o.id) AS order_count,COALESCE(SUM(oi.quantity),0) AS item_count
       FROM orders o JOIN order_items oi ON oi.order_id=o.id
       WHERE o.delivery_date=? AND o.status IN ('pending','confirmed')`,
      [nextScheduledDelivery()]
    );
    const payload = {
      period: body.period || "current",
      context: body.context || {},
      low_stock: lowStock,
      revenue: sales.total,
      upcoming_orders: upcoming,
      next_delivery: { date: nextScheduledDelivery(), ...nextDeliveryOrders[0] }
    };
    const response = process.env.GENAI_API_URL
      ? await callAi(process.env.GENAI_API_URL, process.env.GENAI_API_KEY, payload)
      : process.env.GENAI_API_KEY
        ? await callOpenAi(process.env.GENAI_API_KEY, payload)
        : null;
    if (!response) {
      const upcomingCount = upcoming.reduce((total, row) => total + Number(row.order_count), 0);
      const pendingCount = Number(upcoming.find((row) => row.status === "pending")?.order_count || 0);
      const nextDelivery = nextDeliveryOrders[0];
      const recommendations = lowStock.map((item) =>
        `Segera lakukan restok ${item.name} (${item.stock}/${item.minimum_stock} ${item.unit}).`
      );
      if (pendingCount) recommendations.push(`Tinjau ${pendingCount} pesanan mendatang yang masih menunggu konfirmasi.`);
      if (!upcomingCount) recommendations.push("Belum ada pesanan mendatang; periksa jadwal produksi dan tindak lanjuti permintaan pelanggan.");
      if (Number(nextDelivery.item_count)) {
        recommendations.push(
          `Siapkan ${nextDelivery.item_count} item untuk ${nextScheduledDelivery()} dari ${nextDelivery.order_count} pesanan terjadwal.`
        );
      }
      return res.json({
        success: true,
        message: "Fallback rekomendasi operasional",
        data: {
          source: "fallback",
          summary: `${upcomingCount} pesanan mendatang, omzet tercatat ${Number(sales.total).toLocaleString("id-ID")} rupiah, dan ${lowStock.length} bahan di bawah batas minimum.`,
          recommendations
        }
      });
    }
    res.json({ success: true, message: "Insight operasional diterima", data: { ...response, source: "ai" } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

module.exports = router;
