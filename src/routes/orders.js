const express = require("express");
const { z } = require("zod");
const { all, get, run, transaction } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

const orderSchema = z.object({
  customer_name: z.string().trim().min(1),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  delivery_method: z.string().trim().min(1),
  status: z.enum(["pending", "confirmed", "completed", "cancelled"]).optional(),
  notes: z.string().optional(),
  items: z.array(z.object({
    product_id: z.number().int().positive(),
    quantity: z.number().int().positive()
  })).min(1)
});

async function calculateRequirements(items) {
  const requirements = new Map();
  for (const item of items) {
    const recipes = await all(
      "SELECT r.*,i.name,i.unit AS stock_unit,i.stock FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=?",
      [item.product_id]
    );
    for (const recipe of recipes) {
      const required = (item.quantity / recipe.batch_quantity) * recipe.ingredient_quantity;
      const current = requirements.get(recipe.ingredient_id) || {
        ingredient_id: recipe.ingredient_id,
        name: recipe.name,
        unit: recipe.unit,
        required: 0,
        available: recipe.stock
      };
      current.required += required;
      requirements.set(recipe.ingredient_id, current);
    }
  }
  return [...requirements.values()].map((row) => ({
    ...row,
    shortage: Math.max(0, row.required - row.available)
  }));
}

async function applyConfirmedStock(orderId, items) {
  const existing = await get(
    "SELECT id FROM stock_movements WHERE order_id=? AND type='OUT' LIMIT 1",
    [orderId]
  );
  if (existing) return;
  const requirements = await calculateRequirements(items);
  for (const requirement of requirements) {
    const quantity = Math.max(0, Math.min(requirement.required, requirement.available));
    if (quantity <= 0) continue;
    await run("UPDATE ingredients SET stock=stock-?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [quantity, requirement.ingredient_id]);
    await run(
      "INSERT INTO stock_movements (ingredient_id,type,quantity,reason,order_id) VALUES (?,?,?,?,?)",
      [requirement.ingredient_id, "OUT", quantity, "Pengurangan otomatis pesanan dikonfirmasi", orderId]
    );
  }
}

async function restoreCancelledStock(orderId) {
  const movements = await all(
    "SELECT * FROM stock_movements WHERE order_id=? AND type='OUT'",
    [orderId]
  );
  for (const movement of movements) {
    await run("UPDATE ingredients SET stock=stock+?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [movement.quantity, movement.ingredient_id]);
    await run(
      "INSERT INTO stock_movements (ingredient_id,type,quantity,reason,order_id) VALUES (?,?,?,?,?)",
      [movement.ingredient_id, "IN", movement.quantity, "Pengembalian stok pesanan dibatalkan", orderId]
    );
  }
  await run("DELETE FROM stock_movements WHERE order_id=? AND type='OUT'", [orderId]);
}

async function validateQuota(deliveryDate, items, excludedOrderId = null) {
  const grouped = new Map();
  for (const item of items) {
    grouped.set(item.product_id, (grouped.get(item.product_id) || 0) + item.quantity);
  }
  for (const [productId, quantity] of grouped) {
    const product = await get("SELECT * FROM products WHERE id=? AND status='ACTIVE'", [productId]);
    if (!product) throw Object.assign(new Error(`Produk ${productId} tidak aktif atau tidak ditemukan`), { status: 404 });
    const exclusion = excludedOrderId ? " AND o.id<>?" : "";
    const params = excludedOrderId
      ? [deliveryDate, productId, excludedOrderId]
      : [deliveryDate, productId];
    const booked = await get(
      `SELECT COALESCE(SUM(oi.quantity),0) AS quantity
       FROM orders o JOIN order_items oi ON oi.order_id=o.id
       WHERE o.delivery_date=? AND oi.product_id=? AND o.status IN ('confirmed','completed')${exclusion}`,
      params
    );
    if (Number(booked.quantity) + quantity > product.quota_limit) {
      throw Object.assign(
        new Error(`Kuota ${product.name} terlampaui pada ${deliveryDate}. Tersisa ${Math.max(0, product.quota_limit - Number(booked.quantity))} slot/pcs`),
        { status: 409, data: { product_id: productId, booked: Number(booked.quantity), limit: product.quota_limit } }
      );
    }
  }
}

router.get("/", async (req, res, next) => {
  try {
    const filters = [];
    const params = [];
    if (req.query.order_date) { filters.push("o.order_date=?"); params.push(req.query.order_date); }
    if (req.query.delivery_date) { filters.push("o.delivery_date=?"); params.push(req.query.delivery_date); }
    if (req.query.status) { filters.push("o.status=?"); params.push(req.query.status); }
    if (req.query.product_id) {
      filters.push("EXISTS (SELECT 1 FROM order_items fi WHERE fi.order_id=o.id AND fi.product_id=?)");
      params.push(req.query.product_id);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const orders = await all(`SELECT o.* FROM orders o ${where} ORDER BY o.delivery_date DESC,o.id DESC`, params);
    for (const order of orders) {
      order.items = await all(
        "SELECT oi.*,p.name AS product_name FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?",
        [order.id]
      );
    }
    res.json({ success: true, message: "Daftar pesanan", data: orders });
  } catch (error) { next(error); }
});

router.get("/:id", async (req, res, next) => {
  try {
    const order = await get("SELECT * FROM orders WHERE id=?", [req.params.id]);
    if (!order) return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan", data: null });
    order.items = await all(
      "SELECT oi.*,p.name AS product_name FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?",
      [order.id]
    );
    res.json({ success: true, message: "Detail pesanan", data: order });
  } catch (error) { next(error); }
});

router.post("/", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = orderSchema.parse(req.body);
    const initialStatus = body.status || "pending";
    const orderId = await transaction(async () => {
      if (initialStatus === "confirmed" || initialStatus === "completed") {
        await validateQuota(body.delivery_date, body.items);
      }
      let totalPrice = 0;
      const resolvedItems = [];
      for (const item of body.items) {
        const product = await get("SELECT * FROM products WHERE id=? AND status='ACTIVE'", [item.product_id]);
        if (!product) throw Object.assign(new Error(`Produk ${item.product_id} tidak ditemukan`), { status: 404 });
        const subtotal = product.selling_price * item.quantity;
        totalPrice += subtotal;
        resolvedItems.push({ ...item, unit_price: product.selling_price, subtotal });
      }
      const requirements = await calculateRequirements(resolvedItems);
      const inventoryStatus = requirements.some((row) => row.shortage > 0) ? "INSUFFICIENT" : "SUFFICIENT";
      const result = await run(
        "INSERT INTO orders (customer_name,order_date,delivery_date,delivery_method,status,total_price,notes,inventory_status,inventory_shortages) VALUES (?,?,?,?,?,?,?,?,?)",
        [body.customer_name, body.order_date, body.delivery_date, body.delivery_method, initialStatus, totalPrice, body.notes || null,
         inventoryStatus, requirements.some((row) => row.shortage > 0) ? JSON.stringify(requirements) : null]
      );
      for (const item of resolvedItems) {
        await run(
          "INSERT INTO order_items (order_id,product_id,quantity,unit_price,subtotal) VALUES (?,?,?,?,?)",
          [result.id, item.product_id, item.quantity, item.unit_price, item.subtotal]
        );
      }
      if (initialStatus === "confirmed" || initialStatus === "completed") {
        await run("INSERT OR IGNORE INTO sales_records (order_id,sale_date,total_revenue,transaction_info) VALUES (?,?,?,?)",
          [result.id, body.delivery_date, totalPrice, "Pesanan dikonfirmasi"]);
        await applyConfirmedStock(result.id, resolvedItems);
      }
      return result.id;
    });
    const order = await get("SELECT * FROM orders WHERE id=?", [orderId]);
    res.status(201).json({
      success: true,
      message: "Pesanan berhasil disimpan",
      data: { order_id: orderId, status: order.status, inventory_status: order.inventory_status }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.put("/:id", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = orderSchema.parse(req.body);
    await transaction(async () => {
      const existing = await get("SELECT * FROM orders WHERE id=?", [req.params.id]);
      if (!existing) throw Object.assign(new Error("Pesanan tidak ditemukan"), { status: 404 });
      const nextStatus = body.status || existing.status;
      if (nextStatus === "confirmed" || nextStatus === "completed") {
        await validateQuota(body.delivery_date, body.items, req.params.id);
      }
      if (existing.status === "confirmed" || existing.status === "completed") {
        await restoreCancelledStock(existing.id);
      }
      await run("DELETE FROM order_items WHERE order_id=?", [req.params.id]);
      let totalPrice = 0;
      const resolvedItems = [];
      for (const item of body.items) {
        const product = await get("SELECT * FROM products WHERE id=? AND status='ACTIVE'", [item.product_id]);
        if (!product) throw Object.assign(new Error(`Produk ${item.product_id} tidak ditemukan`), { status: 404 });
        resolvedItems.push({ ...item, unit_price: product.selling_price, subtotal: product.selling_price * item.quantity });
        totalPrice += product.selling_price * item.quantity;
      }
      const requirements = await calculateRequirements(resolvedItems);
      const inventoryStatus = requirements.some((row) => row.shortage > 0) ? "INSUFFICIENT" : "SUFFICIENT";
      await run(
        "UPDATE orders SET customer_name=?,order_date=?,delivery_date=?,delivery_method=?,status=?,total_price=?,notes=?,inventory_status=?,inventory_shortages=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [body.customer_name, body.order_date, body.delivery_date, body.delivery_method, nextStatus, totalPrice,
         body.notes || null, inventoryStatus, requirements.some((row) => row.shortage > 0) ? JSON.stringify(requirements) : null, req.params.id]
      );
      for (const item of resolvedItems) {
        await run("INSERT INTO order_items (order_id,product_id,quantity,unit_price,subtotal) VALUES (?,?,?,?,?)",
          [req.params.id, item.product_id, item.quantity, item.unit_price, item.subtotal]);
      }
      if (nextStatus === "confirmed" || nextStatus === "completed") {
        await run(
          `INSERT INTO sales_records (order_id,sale_date,total_revenue,transaction_info)
           VALUES (?,?,?,?)
           ON CONFLICT(order_id) DO UPDATE SET sale_date=excluded.sale_date,total_revenue=excluded.total_revenue`,
          [req.params.id, body.delivery_date, totalPrice, "Pesanan dikonfirmasi"]
        );
        await applyConfirmedStock(req.params.id, resolvedItems);
      } else {
        await run("DELETE FROM sales_records WHERE order_id=?", [req.params.id]);
      }
    });
    res.json({ success: true, message: "Pesanan berhasil diperbarui", data: { id: Number(req.params.id) } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.patch("/:id/status", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({ status: z.enum(["pending", "confirmed", "completed", "cancelled"]) }).parse(req.body);
    await transaction(async () => {
      const order = await get("SELECT * FROM orders WHERE id=?", [req.params.id]);
      if (!order) throw Object.assign(new Error("Pesanan tidak ditemukan"), { status: 404 });
      if (order.status === body.status) return;
      const items = await all("SELECT oi.*,p.name FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?", [req.params.id]);
      if (body.status === "confirmed" || body.status === "completed") {
        await validateQuota(order.delivery_date, items, req.params.id);
        await run("INSERT OR IGNORE INTO sales_records (order_id,sale_date,total_revenue,transaction_info) VALUES (?,?,?,?)",
          [order.id, order.delivery_date, order.total_price, "Pesanan dikonfirmasi"]);
        await applyConfirmedStock(order.id, items);
      }
      if (!["confirmed", "completed"].includes(body.status) &&
          ["confirmed", "completed"].includes(order.status)) {
        await restoreCancelledStock(order.id);
        await run("DELETE FROM sales_records WHERE order_id=?", [order.id]);
      }
      await run("UPDATE orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [body.status, req.params.id]);
    });
    res.json({ success: true, message: "Status pesanan diperbarui", data: { id: Number(req.params.id), status: body.status } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.delete("/:id", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const result = await transaction(async () => {
      const order = await get("SELECT * FROM orders WHERE id=?", [req.params.id]);
      if (!order) throw Object.assign(new Error("Pesanan tidak ditemukan"), { status: 404 });
      if (order.status !== "cancelled") await restoreCancelledStock(order.id);
      await run("UPDATE orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?", [req.params.id]);
      await run("DELETE FROM sales_records WHERE order_id=?", [req.params.id]);
      return order;
    });
    res.json({ success: true, message: "Pesanan dibatalkan dan kuota dilepas", data: { id: result.id, status: "cancelled" } });
  } catch (error) { next(error); }
});

module.exports = router;
