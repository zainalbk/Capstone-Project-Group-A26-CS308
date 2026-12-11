const express = require("express");
const { z } = require("zod");
const { all, get, run } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

const productSchema = z.object({
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  selling_price: z.number().int().nonnegative(),
  quota_limit: z.number().int().nonnegative(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional()
});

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

router.post("/", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = productSchema.parse(req.body);
    const result = await run(
      "INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
      [body.name, body.category, body.selling_price, body.quota_limit, body.status || "ACTIVE"]
    );
    res.status(201).json({ success: true, message: "Produk berhasil ditambahkan", data: { id: result.id } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.put("/:id", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = productSchema.parse(req.body);
    const result = await run(
      "UPDATE products SET name=?,category=?,selling_price=?,quota_limit=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [body.name, body.category, body.selling_price, body.quota_limit, body.status || "ACTIVE", req.params.id]
    );
    if (!result.changes) return res.status(404).json({ success: false, message: "Produk tidak ditemukan", data: null });
    res.json({ success: true, message: "Produk berhasil diperbarui", data: { id: Number(req.params.id) } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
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
