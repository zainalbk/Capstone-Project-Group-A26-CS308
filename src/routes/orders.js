const express = require("express");
const { z } = require("zod");
const { all, get, run, transaction } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { createRateLimiter } = require("../middleware/rateLimit");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {
  createPaymentProofUpload,
  isSupabaseStorageConfigured,
  isValidPaymentProofPath,
  readPaymentProof,
  removePaymentProof: removeStoredPaymentProof
} = require("../storage");

const router = express.Router();
const publicOrderRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === "test" ? 1000 : 30,
  message: "Terlalu banyak pesanan dari jaringan ini. Coba lagi nanti."
});
const publicOrderTrackingRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === "test" ? 1000 : 20,
  message: "Terlalu banyak pencarian pesanan dari jaringan ini. Coba lagi nanti."
});
const publicProofRateLimit = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === "test" ? 1000 : 60,
  message: "Terlalu banyak permintaan unggah bukti pembayaran. Coba lagi nanti."
});
const paymentProofDirectory = path.resolve(process.env.PAYMENT_PROOF_DIRECTORY || "./data/payment-proofs");
const deliveryMethods = [
  "Kurir Instant (Dipesan oleh customer)",
  "Sameday Ahsan Express (Dipesan oleh kami, lebih murah, estimasi sampai 15.00 - 17.00)",
  "Self-pickup - Komplek Cipta Graha Bandung",
  "Paxel (Pulau Jawa)"
];
const proofMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const paymentProofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    if (!proofMimeTypes.has(file.mimetype)) {
      return callback(Object.assign(new Error("Bukti pembayaran harus berupa JPG, PNG, WebP, atau PDF."), { status: 400 }));
    }
    callback(null, true);
  }
});

function receivePaymentProof(req, res, next) {
  paymentProofUpload.single("payment_proof")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

function paymentProofExtension(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buffer.toString("ascii", 0, 5) === "%PDF-") return "pdf";
  return "";
}

function validatePaymentProof(buffer, mimetype) {
  const extension = paymentProofExtension(buffer);
  const expectedExtension = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf"
  }[mimetype];
  if (!expectedExtension || extension !== expectedExtension) {
    throw Object.assign(new Error("Isi file tidak sesuai dengan format bukti pembayaran yang diizinkan."), { status: 400 });
  }
  return extension;
}

async function savePaymentProof(file) {
  if (!file) throw Object.assign(new Error("Bukti pembayaran wajib diunggah."), { status: 400 });
  const extension = validatePaymentProof(file.buffer, file.mimetype);
  const filename = `${crypto.randomBytes(24).toString("hex")}.${extension}`;
  await fs.promises.mkdir(paymentProofDirectory, { recursive: true });
  await fs.promises.writeFile(path.join(paymentProofDirectory, filename), file.buffer, { flag: "wx" });
  return filename;
}

async function receivePublicPaymentProof(file, objectPath) {
  if (!isSupabaseStorageConfigured()) return savePaymentProof(file);
  if (!isValidPaymentProofPath(objectPath)) {
    throw Object.assign(new Error("Bukti pembayaran belum diunggah atau sudah kedaluwarsa."), { status: 400 });
  }
  const buffer = await readPaymentProof(objectPath, paymentProofDirectory);
  if (!buffer) {
    throw Object.assign(new Error("Bukti pembayaran tidak ditemukan. Unggah kembali berkas Anda."), { status: 400 });
  }
  const extension = paymentProofExtension(buffer);
  if (buffer.length > 10 * 1024 * 1024 || !extension || !objectPath.endsWith(`.${extension}`)) {
    throw Object.assign(new Error("Isi file tidak sesuai dengan format bukti pembayaran yang diizinkan."), { status: 400 });
  }
  return objectPath;
}

async function removePaymentProof(filename) {
  try {
    await removeStoredPaymentProof(filename, paymentProofDirectory);
  } catch (error) {
    console.error("Could not remove payment proof:", error);
  }
}

const calendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Tanggal tidak valid.");

const orderSchema = z.object({
  customer_name: z.string().trim().min(1).max(120),
  customer_phone: z.string().trim().max(24).optional().default("").refine((value) => {
    if (!value) return true;
    const digits = value.replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15 && /^\+?[0-9][0-9\s()-]*$/.test(value);
  }, "Nomor WhatsApp tidak valid."),
  delivery_address: z.string().trim().max(500).optional().default(""),
  order_date: calendarDateSchema,
  delivery_date: calendarDateSchema,
  delivery_method: z.string().trim().min(1).max(100),
  status: z.enum(["pending", "confirmed", "completed", "cancelled"]).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(z.object({
    product_id: z.number().int().positive().safe(),
    quantity: z.number().int().positive().safe().max(10000)
  })).min(1).max(30)
});

const publicOrderSchema = z.object({
  customer_name: z.string().trim().min(1).max(120),
  customer_phone: z.string().trim().min(8).max(24).refine((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15 && /^\+?[0-9][0-9\s()-]*$/.test(value);
  }, "Nomor WhatsApp tidak valid."),
  delivery_address: z.string().trim().max(500).optional().default(""),
  delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  delivery_method: z.enum(deliveryMethods),
  notes: z.string().trim().max(1000).optional().default(""),
  items: z.union([
    z.string().transform((value, context) => {
      try {
        return JSON.parse(value);
      } catch {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Daftar menu tidak valid." });
        return z.NEVER;
      }
    }),
    z.array(z.object({ product_id: z.coerce.number().int().positive(), quantity: z.coerce.number().int().min(1).max(50) }))
  ]).pipe(z.array(z.object({
    product_id: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().min(1).max(50)
  })).min(1).max(30)),
  greeting_card: z.union([z.enum(["true", "false"]), z.boolean()]).optional().default("false"),
  payment_proof_key: z.string().max(80).optional()
});

const publicOrderTrackingSchema = z.object({
  order_number: z.string().trim().min(1).max(24).regex(/^(?:#?TW-)?\d{1,15}$/i),
  customer_phone: z.string().trim().min(8).max(24).refine((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15 && /^\+?[0-9][0-9\s()-]*$/.test(value);
  })
});

function normalizeCustomerPhone(value) {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("0062")) return `0${digits.slice(4)}`;
  if (digits.startsWith("62")) return `0${digits.slice(2)}`;
  return digits;
}

router.post("/payment-proof/upload-url", publicProofRateLimit, async (req, res, next) => {
  try {
    const body = z.object({
      content_type: z.string().min(1),
      size: z.number().int().positive()
    }).parse(req.body);
    res.json({
      success: true,
      message: "Mode unggah bukti pembayaran",
      data: await createPaymentProofUpload(body.content_type, body.size)
    });
  } catch (error) {
    if (error.name === "ZodError") {
      error.status = 400;
      error.message = error.issues.map((issue) => issue.message).join(" ");
    }
    next(error);
  }
});

router.post("/public", publicOrderRateLimit, receivePaymentProof, async (req, res, next) => {
  let paymentProofFilename = "";
  try {
    const body = publicOrderSchema.parse(req.body);
    if (!body.delivery_method.startsWith("Self-pickup") && !body.delivery_address) {
      throw Object.assign(new Error("Alamat pengiriman wajib diisi untuk pesanan kurir."), { status: 400 });
    }
    const deliveryDate = new Date(`${body.delivery_date}T00:00:00.000Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (Number.isNaN(deliveryDate.getTime()) || deliveryDate.toISOString().slice(0, 10) !== body.delivery_date ||
        deliveryDate <= today || ![2, 5].includes(deliveryDate.getUTCDay())) {
      throw Object.assign(new Error("Pilih tanggal pengiriman mendatang pada hari Selasa atau Jumat."), { status: 400 });
    }
    paymentProofFilename = await receivePublicPaymentProof(req.file, body.payment_proof_key);
    const orderId = await transaction(async () => {
      await validateQuota(body.delivery_date, body.items);
      let totalPrice = 0;
      const resolvedItems = [];
      for (const item of body.items) {
        const product = await get("SELECT * FROM products WHERE id=? AND status='ACTIVE'", [item.product_id]);
        if (!product) throw Object.assign(new Error("Ada menu yang sudah tidak tersedia. Muat ulang halaman dan coba lagi."), { status: 400 });
        const subtotal = Number(product.selling_price) * item.quantity;
        if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(totalPrice + subtotal)) {
          throw Object.assign(new Error("Total pesanan melebihi batas yang dapat diproses."), { status: 400 });
        }
        totalPrice += subtotal;
        resolvedItems.push({ ...item, unit_price: product.selling_price, subtotal });
      }

      const requirements = await calculateRequirements(resolvedItems);
      const inventoryStatus = requirements.some((row) => row.shortage > 0) ? "INSUFFICIENT" : "SUFFICIENT";
      const notes = [
        body.notes,
        body.greeting_card === "true" || body.greeting_card === true ? "Tambahan: kartu ucapan" : ""
      ].filter(Boolean).join("\n") || null;
      const result = await run(
        `INSERT INTO orders
         (customer_name,customer_phone,delivery_address,order_date,delivery_date,delivery_method,status,total_price,notes,payment_proof_filename,inventory_status,inventory_shortages)
         VALUES (?,?,?,?,?,?,'pending',?,?,?,?,?)`,
        [body.customer_name, body.customer_phone, body.delivery_address || null, today.toISOString().slice(0, 10), body.delivery_date,
          body.delivery_method, totalPrice, notes, paymentProofFilename, inventoryStatus,
          requirements.some((row) => row.shortage > 0) ? JSON.stringify(requirements) : null]
      );
      for (const item of resolvedItems) {
        await run(
          "INSERT INTO order_items (order_id,product_id,quantity,unit_price,subtotal) VALUES (?,?,?,?,?)",
          [result.id, item.product_id, item.quantity, item.unit_price, item.subtotal]
        );
      }
      return result.id;
    });

    res.status(201).json({
      success: true,
      message: "Pesanan berhasil dikirim. Kami akan menghubungi Anda melalui WhatsApp.",
      data: { order_id: orderId }
    });
  } catch (error) {
    if (error.name === "ZodError") {
      error.status = 400;
      error.message = error.issues.map((issue) => issue.message).join(" ");
    }
    if (paymentProofFilename) await removePaymentProof(paymentProofFilename);
    next(error);
  }
});

router.post("/public/track", publicOrderTrackingRateLimit, async (req, res, next) => {
  const parsed = publicOrderTrackingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Masukkan nomor pesanan dan nomor WhatsApp yang valid.",
      data: null
    });
  }

  const orderId = Number(parsed.data.order_number.replace(/^#?TW-/i, ""));
  if (!Number.isSafeInteger(orderId) || orderId < 1) {
    return res.status(400).json({
      success: false,
      message: "Masukkan nomor pesanan dan nomor WhatsApp yang valid.",
      data: null
    });
  }

  try {
    const order = await get(
      "SELECT id,customer_phone,status,delivery_date,delivery_method,total_price,updated_at FROM orders WHERE id=?",
      [orderId]
    );
    if (!order || !order.customer_phone ||
        normalizeCustomerPhone(order.customer_phone) !== normalizeCustomerPhone(parsed.data.customer_phone)) {
      return res.status(404).json({
        success: false,
        message: "Pesanan tidak ditemukan. Periksa kembali nomor pesanan dan nomor WhatsApp Anda.",
        data: null
      });
    }

    const items = await all(
      "SELECT p.name AS product_name,oi.quantity,oi.subtotal FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?",
      [order.id]
    );
    res.json({
      success: true,
      message: "Status pesanan",
      data: {
        id: order.id,
        status: order.status,
        delivery_date: order.delivery_date,
        delivery_method: order.delivery_method,
        total_price: order.total_price,
        updated_at: order.updated_at,
        items
      }
    });
  } catch (error) {
    next(error);
  }
});

router.use(authenticate);

router.get("/:id/payment-proof", async (req, res, next) => {
  try {
    const order = await get("SELECT payment_proof_filename FROM orders WHERE id=?", [req.params.id]);
    if (!order) return res.status(404).json({ success: false, message: "Pesanan tidak ditemukan", data: null });
    if (!order.payment_proof_filename ||
        (isSupabaseStorageConfigured()
          ? !isValidPaymentProofPath(order.payment_proof_filename)
          : path.basename(order.payment_proof_filename) !== order.payment_proof_filename)) {
      return res.status(404).json({ success: false, message: "Bukti pembayaran tidak tersedia", data: null });
    }
    const buffer = await readPaymentProof(order.payment_proof_filename, paymentProofDirectory);
    if (!buffer) return res.status(404).json({ success: false, message: "Bukti pembayaran tidak tersedia", data: null });
    const extension = path.extname(order.payment_proof_filename).toLowerCase();
    const contentType = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf" }[extension];
    if (!contentType) return res.status(404).json({ success: false, message: "Bukti pembayaran tidak tersedia", data: null });
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    res.type(contentType).send(buffer);
  } catch (error) { next(error); }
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
        if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(totalPrice + subtotal)) {
          throw Object.assign(new Error("Total pesanan melebihi batas yang dapat diproses."), { status: 400 });
        }
        totalPrice += subtotal;
        resolvedItems.push({ ...item, unit_price: product.selling_price, subtotal });
      }
      const requirements = await calculateRequirements(resolvedItems);
      const inventoryStatus = requirements.some((row) => row.shortage > 0) ? "INSUFFICIENT" : "SUFFICIENT";
      const result = await run(
        "INSERT INTO orders (customer_name,customer_phone,delivery_address,order_date,delivery_date,delivery_method,status,total_price,notes,inventory_status,inventory_shortages) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [body.customer_name, body.customer_phone || null, body.delivery_address || null, body.order_date, body.delivery_date,
         body.delivery_method, initialStatus, totalPrice, body.notes || null,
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
        const subtotal = product.selling_price * item.quantity;
        if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(totalPrice + subtotal)) {
          throw Object.assign(new Error("Total pesanan melebihi batas yang dapat diproses."), { status: 400 });
        }
        resolvedItems.push({ ...item, unit_price: product.selling_price, subtotal });
        totalPrice += subtotal;
      }
      const requirements = await calculateRequirements(resolvedItems);
      const inventoryStatus = requirements.some((row) => row.shortage > 0) ? "INSUFFICIENT" : "SUFFICIENT";
      await run(
        "UPDATE orders SET customer_name=?,customer_phone=?,delivery_address=?,order_date=?,delivery_date=?,delivery_method=?,status=?,total_price=?,notes=?,inventory_status=?,inventory_shortages=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [body.customer_name, body.customer_phone || null, body.delivery_address || null, body.order_date, body.delivery_date,
         body.delivery_method, nextStatus, totalPrice,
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
    const body = z.object({
      status: z.enum(["pending", "confirmed", "completed", "cancelled"]),
      cancellation_reason: z.string().trim().max(500).optional().default("")
    }).parse(req.body);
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
      await run(
        "UPDATE orders SET status=?,cancellation_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [body.status, body.status === "cancelled" ? (body.cancellation_reason || null) : null, req.params.id]
      );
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
