const express = require("express");
const { z } = require("zod");
const { all, get, run, transaction } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/revenue", async (req, res, next) => {
  try {
    const filters = [];
    const params = [];
    if (req.query.start_date) { filters.push("sr.sale_date>=?"); params.push(req.query.start_date); }
    if (req.query.end_date) { filters.push("sr.sale_date<=?"); params.push(req.query.end_date); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const summary = await get(
      `SELECT COALESCE(SUM(total_revenue),0) AS total,COUNT(*) AS transaction_count
       FROM sales_records sr ${where}`,
      params
    );
    const netPercentage = await get(
      "SELECT setting_value FROM business_settings WHERE setting_key='net_revenue_percentage'"
    );
    const netRevenuePercentage = Number(netPercentage?.setting_value ?? 100);
    const transactions = await all(
      `SELECT sr.*,o.customer_name,o.status FROM sales_records sr JOIN orders o ON o.id=sr.order_id ${where}
       ORDER BY sr.sale_date DESC,sr.id DESC`,
      params
    );
    const byProduct = await all(
      `SELECT p.id,p.name,COALESCE(SUM(oi.quantity),0) AS quantity,
              COALESCE(SUM(oi.subtotal),0) AS revenue
       FROM sales_records sr
       JOIN order_items oi ON oi.order_id=sr.order_id
       JOIN products p ON p.id=oi.product_id
       ${where}
       GROUP BY p.id,p.name ORDER BY revenue DESC`,
      params
    );
    res.json({
      success: true,
      message: "Ringkasan omzet",
      data: {
        summary: {
          ...summary,
          gross_total: Number(summary.total),
          net_revenue_percentage: netRevenuePercentage,
          net_total: Math.round(Number(summary.total) * netRevenuePercentage / 100)
        },
        transactions,
        by_product: byProduct
      }
    });
  } catch (error) { next(error); }
});

router.get("/settings", async (_req, res, next) => {
  try {
    const setting = await get(
      "SELECT setting_value FROM business_settings WHERE setting_key='net_revenue_percentage'"
    );
    res.json({
      success: true,
      message: "Pengaturan keuangan",
      data: { net_revenue_percentage: Number(setting?.setting_value ?? 100) }
    });
  } catch (error) { next(error); }
});

router.patch("/settings", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({ net_revenue_percentage: z.number().min(0).max(100) }).parse(req.body);
    await run(
      `INSERT INTO business_settings (setting_key,setting_value) VALUES ('net_revenue_percentage',?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value`,
      [body.net_revenue_percentage]
    );
    res.json({
      success: true,
      message: "Persentase omzet bersih diperbarui",
      data: { net_revenue_percentage: body.net_revenue_percentage }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.get("/employees", async (_req, res, next) => {
  try {
    res.json({ success: true, message: "Daftar karyawan", data: await all("SELECT * FROM employees ORDER BY name") });
  } catch (error) { next(error); }
});

router.post("/employees", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().trim().min(1),
      commission_method: z.enum(["PERCENTAGE", "FIXED"]).default("PERCENTAGE"),
      commission_rate: z.number().nonnegative().default(0),
      status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE")
    }).parse(req.body);
    const result = await run(
      "INSERT INTO employees (name,commission_method,commission_rate,status) VALUES (?,?,?,?)",
      [body.name, body.commission_method, body.commission_rate, body.status]
    );
    res.status(201).json({ success: true, message: "Karyawan berhasil ditambahkan", data: { id: result.id } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.put("/employees/:id", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().trim().min(1),
      commission_method: z.enum(["PERCENTAGE", "FIXED"]),
      commission_rate: z.number().nonnegative(),
      status: z.enum(["ACTIVE", "INACTIVE"])
    }).parse(req.body);
    const result = await run(
      `UPDATE employees
       SET name=?,commission_method=?,commission_rate=?,status=?,updated_at=CURRENT_TIMESTAMP
       WHERE id=?`,
      [body.name, body.commission_method, body.commission_rate, body.status, req.params.id]
    );
    if (!result.changes) {
      return res.status(404).json({ success: false, message: "Karyawan tidak ditemukan", data: null });
    }
    res.json({ success: true, message: "Pengaturan karyawan diperbarui", data: { id: Number(req.params.id) } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.post("/commissions/calculate", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      employee_id: z.number().int().positive(),
      period: z.string().trim().min(1),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      order_id: z.number().int().positive().optional()
    }).parse(req.body);
    if (body.start_date > body.end_date) {
      throw Object.assign(new Error("Tanggal mulai harus sebelum atau sama dengan tanggal akhir"), { status: 400 });
    }
    const result = await transaction(async () => {
      const employee = await get("SELECT * FROM employees WHERE id=? AND status='ACTIVE'", [body.employee_id]);
      if (!employee) throw Object.assign(new Error("Karyawan tidak ditemukan"), { status: 404 });
      const orderFilter = body.order_id ? "AND sr.order_id=?" : "AND sr.sale_date BETWEEN ? AND ?";
      const params = body.order_id ? [body.order_id] : [body.start_date, body.end_date];
      const sales = await all(`SELECT sr.* FROM sales_records sr WHERE 1=1 ${orderFilter}`, params);
      let count = 0;
      let total = 0;
      for (const sale of sales) {
        const calculationBase = sale.total_revenue;
        const existing = await get(
          "SELECT id FROM commissions WHERE employee_id=? AND order_id=?",
          [body.employee_id, sale.order_id]
        );
        if (existing) continue;
        const commissionValue = employee.commission_method === "FIXED"
          ? employee.commission_rate
          : Math.round(calculationBase * employee.commission_rate / 100);
        await run(
          "INSERT INTO commissions (employee_id,order_id,period,calculation_base,commission_value) VALUES (?,?,?,?,?)",
          [body.employee_id, sale.order_id, body.period, calculationBase, commissionValue]
        );
        count++;
        total += commissionValue;
      }
      return { count, total };
    });
    res.status(201).json({ success: true, message: "Komisi berhasil dihitung", data: result });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.get("/commissions", async (req, res, next) => {
  try {
    const filters = [];
    const params = [];
    if (req.query.employee_id) { filters.push("c.employee_id=?"); params.push(req.query.employee_id); }
    if (req.query.period) { filters.push("c.period=?"); params.push(req.query.period); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const commissions = await all(
      `SELECT c.*,e.name AS employee_name,e.commission_method,e.commission_rate
       FROM commissions c JOIN employees e ON e.id=c.employee_id ${where}
       ORDER BY c.recorded_at DESC`,
      params
    );
    res.json({ success: true, message: "Riwayat komisi", data: commissions });
  } catch (error) { next(error); }
});

router.patch("/commissions/:id/payment", authorize("OWNER"), async (req, res, next) => {
  try {
    const body = z.object({ payment_status: z.enum(["UNPAID", "PAID"]) }).parse(req.body);
    const result = await run("UPDATE commissions SET payment_status=? WHERE id=?", [body.payment_status, req.params.id]);
    if (!result.changes) return res.status(404).json({ success: false, message: "Komisi tidak ditemukan", data: null });
    res.json({ success: true, message: "Status pembayaran diperbarui", data: { id: Number(req.params.id), payment_status: body.payment_status } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

module.exports = router;
