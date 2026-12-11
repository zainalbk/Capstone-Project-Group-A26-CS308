const express = require("express");
const { z } = require("zod");
const { all, get, run, transaction } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

router.get("/ingredients", async (_req, res, next) => {
  try {
    res.json({ success: true, message: "Daftar bahan baku", data: await all("SELECT * FROM ingredients ORDER BY name") });
  } catch (error) { next(error); }
});

router.post("/ingredients", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      name: z.string().trim().min(1),
      unit: z.string().trim().min(1),
      stock: z.number().nonnegative().default(0),
      minimum_stock: z.number().nonnegative().default(0)
    }).parse(req.body);
    const result = await run(
      "INSERT INTO ingredients (name,unit,stock,minimum_stock) VALUES (?,?,?,?)",
      [body.name, body.unit, body.stock, body.minimum_stock]
    );
    if (body.stock !== 0) {
      await run("INSERT INTO stock_movements (ingredient_id,type,quantity,reason) VALUES (?,?,?,?)",
        [result.id, "IN", body.stock, "Saldo awal"]);
    }
    res.status(201).json({ success: true, message: "Bahan baku berhasil ditambahkan", data: { id: result.id } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.patch("/ingredients/:id/stock", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      type: z.enum(["IN", "OUT", "ADJUSTMENT"]),
      quantity: z.number().positive(),
      reason: z.string().trim().optional()
    }).parse(req.body);
    const result = await transaction(async () => {
      const ingredient = await get("SELECT * FROM ingredients WHERE id=?", [req.params.id]);
      if (!ingredient) throw Object.assign(new Error("Bahan baku tidak ditemukan"), { status: 404 });
      let nextStock = ingredient.stock;
      if (body.type === "IN") nextStock += body.quantity;
      if (body.type === "OUT") nextStock -= body.quantity;
      if (body.type === "ADJUSTMENT") nextStock = body.quantity;
      if (nextStock < 0) throw Object.assign(new Error("Stok tidak boleh negatif"), { status: 400 });
      await run("UPDATE ingredients SET stock=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [nextStock, req.params.id]);
      await run(
        "INSERT INTO stock_movements (ingredient_id,type,quantity,reason) VALUES (?,?,?,?)",
        [req.params.id, body.type, body.quantity, body.reason || null]
      );
      return nextStock;
    });
    res.json({ success: true, message: "Stok berhasil diperbarui", data: { stock: result } });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.get("/movements", async (req, res, next) => {
  try {
    const ingredientId = req.query.ingredient_id;
    const sql = ingredientId
      ? "SELECT sm.*,i.name AS ingredient_name FROM stock_movements sm JOIN ingredients i ON i.id=sm.ingredient_id WHERE sm.ingredient_id=? ORDER BY sm.transaction_date DESC"
      : "SELECT sm.*,i.name AS ingredient_name FROM stock_movements sm JOIN ingredients i ON i.id=sm.ingredient_id ORDER BY sm.transaction_date DESC";
    res.json({ success: true, message: "Riwayat stok", data: await all(sql, ingredientId ? [ingredientId] : []) });
  } catch (error) { next(error); }
});

router.get("/recipes", async (_req, res, next) => {
  try {
    const rows = await all(
      "SELECT r.*,p.name AS product_name,i.name AS ingredient_name FROM recipes r JOIN products p ON p.id=r.product_id JOIN ingredients i ON i.id=r.ingredient_id ORDER BY p.name"
    );
    res.json({ success: true, message: "Daftar resep", data: rows });
  } catch (error) { next(error); }
});

router.put("/products/:productId/recipes", authorize("OWNER", "ADMIN"), async (req, res, next) => {
  try {
    const body = z.object({
      recipes: z.array(z.object({
        ingredient_id: z.number().int().positive(),
        batch_quantity: z.number().positive(),
        ingredient_quantity: z.number().nonnegative(),
        unit: z.string().trim().min(1)
      })).min(1)
    }).parse(req.body);
    await transaction(async () => {
      await run("DELETE FROM recipes WHERE product_id=?", [req.params.productId]);
      for (const recipe of body.recipes) {
        await run(
          "INSERT INTO recipes (product_id,ingredient_id,batch_quantity,ingredient_quantity,unit) VALUES (?,?,?,?,?)",
          [req.params.productId, recipe.ingredient_id, recipe.batch_quantity, recipe.ingredient_quantity, recipe.unit]
        );
      }
    });
    res.json({ success: true, message: "Resep produk berhasil diperbarui", data: null });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

module.exports = router;
