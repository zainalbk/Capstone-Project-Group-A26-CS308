const express = require("express");
const { z } = require("zod");
const { all, get, run } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const multer = require("multer");
const path = require("path");
const { removePublicImage, savePublicImage } = require("../storage");

const router = express.Router();
const uploadDirectory = path.join(__dirname, "..", "..", "public", "uploads", "products");
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const productImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    if (!imageTypes.has(file.mimetype)) {
      return callback(Object.assign(new Error("Gambar harus berformat JPG, PNG, atau WebP."), { status: 400 }));
    }
    callback(null, true);
  }
});

function receiveProductImage(req, res, next) {
  productImageUpload.single("image")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

async function saveProductImage(file) {
  if (!file) return "";
  return savePublicImage(file, {
    folder: "products",
    localDirectory: uploadDirectory,
    localUrlPrefix: "/uploads/products/"
  });
}

async function removeStoredImage(imageUrl) {
  await removePublicImage(imageUrl, {
    folder: "products",
    localDirectory: uploadDirectory,
    localUrlPrefix: "/uploads/products/"
  });
}

const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).optional(),
  selling_price: z.coerce.number().int().nonnegative().safe(),
  quota_limit: z.coerce.number().int().nonnegative().safe(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional()
});

router.get("/public", async (_req, res, next) => {
  try {
    const products = await all(
      "SELECT id,name,category,description,image_url,selling_price FROM products WHERE status='ACTIVE' ORDER BY name"
    );
    res.json({ success: true, message: "Menu aktif", data: products });
  } catch (error) { next(error); }
});

router.get("/public/availability", async (req, res, next) => {
  try {
    const { delivery_date: deliveryDate } = z.object({
      delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    }).parse(req.query);
    const date = new Date(`${deliveryDate}T00:00:00.000Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== deliveryDate ||
        date <= today || ![2, 5].includes(date.getUTCDay())) {
      throw Object.assign(new Error("Pilih tanggal pengiriman mendatang pada hari Selasa atau Jumat."), { status: 400 });
    }

    const products = await all(
      `SELECT p.id,p.name,p.category,p.description,p.image_url,p.selling_price,
              CASE
                WHEN p.quota_limit-COALESCE(booked.quantity,0) < 0 THEN 0
                ELSE p.quota_limit-COALESCE(booked.quantity,0)
              END AS remaining_quota
       FROM products p
       LEFT JOIN (
         SELECT oi.product_id,SUM(oi.quantity) AS quantity
         FROM orders o
         JOIN order_items oi ON oi.order_id=o.id
         WHERE o.delivery_date=? AND o.status IN ('confirmed','completed')
         GROUP BY oi.product_id
       ) booked ON booked.product_id=p.id
       WHERE p.status='ACTIVE'
       ORDER BY p.name`,
      [deliveryDate]
    );
    res.json({
      success: true,
      message: "Ketersediaan menu untuk batch pengiriman",
      data: { delivery_date: deliveryDate, products }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.use(authenticate);

router.get("/", async (_req, res, next) => {
  try {
    res.json({ success: true, message: "Daftar produk", data: await all("SELECT * FROM products ORDER BY name") });
  } catch (error) { next(error); }
});

router.get("/:id", async (req, res, next) => {
  try {
    const product = await get("SELECT * FROM products WHERE id = ?", [req.params.id]);
    if (!product) return res.status(404).json({ success: false, message: "Produk tidak ditemukan", data: null });
    res.json({ success: true, message: "Detail produk", data: product });
  } catch (error) { next(error); }
});

router.post("/", authorize("OWNER", "ADMIN"), receiveProductImage, async (req, res, next) => {
  let imageUrl = "";
  try {
    const body = productSchema.parse(req.body);
    imageUrl = await saveProductImage(req.file);
    const result = await run(
      "INSERT INTO products (name,category,description,image_url,selling_price,quota_limit,status) VALUES (?,?,?,?,?,?,?)",
      [body.name, body.category, body.description || "", imageUrl, body.selling_price, body.quota_limit, body.status || "ACTIVE"]
    );
    res.status(201).json({ success: true, message: "Produk berhasil ditambahkan", data: { id: result.id } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    if (imageUrl) await removeStoredImage(imageUrl);
    next(error);
  }
});

router.put("/:id", authorize("OWNER", "ADMIN"), receiveProductImage, async (req, res, next) => {
  let imageUrl = "";
  let previousImageUrl = "";
  try {
    const body = productSchema.parse(req.body);
    const product = await get("SELECT image_url,description FROM products WHERE id=?", [req.params.id]);
    if (!product) return res.status(404).json({ success: false, message: "Produk tidak ditemukan", data: null });
    previousImageUrl = product.image_url;
    imageUrl = await saveProductImage(req.file);
    const result = await run(
      "UPDATE products SET name=?,category=?,description=?,image_url=?,selling_price=?,quota_limit=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [body.name, body.category, body.description ?? product.description ?? "", imageUrl || previousImageUrl, body.selling_price,
       body.quota_limit, body.status || "ACTIVE", req.params.id]
    );
    if (!result.changes) {
      if (imageUrl) await removeStoredImage(imageUrl);
      return res.status(404).json({ success: false, message: "Produk tidak ditemukan", data: null });
    }
    if (imageUrl && previousImageUrl !== imageUrl) await removeStoredImage(previousImageUrl);
    res.json({ success: true, message: "Produk berhasil diperbarui", data: { id: Number(req.params.id) } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    if (imageUrl) await removeStoredImage(imageUrl);
    next(error);
  }
});

router.delete("/:id", authorize("OWNER"), async (req, res, next) => {
  try {
    const result = await run("UPDATE products SET status='INACTIVE',updated_at=CURRENT_TIMESTAMP WHERE id=?", [req.params.id]);
    if (!result.changes) return res.status(404).json({ success: false, message: "Produk tidak ditemukan", data: null });
    res.json({ success: true, message: "Produk dinonaktifkan", data: { id: Number(req.params.id) } });
  } catch (error) { next(error); }
});

module.exports = router;
