require("dotenv").config();
const bcrypt = require("bcryptjs");
const { db, run, get, close } = require("../src/db");

async function seed() {
  const existingOwner = await get("SELECT id FROM users WHERE role='OWNER' LIMIT 1");
  if (existingOwner) {
    console.log("Seed skipped: database already has an owner.");
    return;
  }

  await run("DELETE FROM sales_records");
  await run("DELETE FROM commissions");
  await run("DELETE FROM employees");
  await run("DELETE FROM stock_movements");
  await run("DELETE FROM order_items");
  await run("DELETE FROM orders");
  await run("DELETE FROM recipes");
  await run("DELETE FROM ingredients");
  await run("DELETE FROM products");
  await run("DELETE FROM users");

  const passwordHash = await bcrypt.hash("Admin123!", 12);
  await run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
    ["Owner Tewiwi", "owner@tewiwi.test", passwordHash, "OWNER"]);
  await run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
    ["Admin Tewiwi", "admin@tewiwi.test", passwordHash, "ADMIN"]);

  await run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Paket Alit", "Roti", 150000, 20, "ACTIVE"]);
  await run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Rustic", "Roti", 45000, 2, "ACTIVE"]);
  await run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Sokupan", "Brownies", 60000, 3, "ACTIVE"]);

  const flour = await run("INSERT INTO ingredients (name,unit,stock,minimum_stock,status) VALUES (?,?,?,?,?)",
    ["Tepung", "gram", 3000, 500, "ACTIVE"]);
  const butter = await run("INSERT INTO ingredients (name,unit,stock,minimum_stock,status) VALUES (?,?,?,?,?)",
    ["Mentega", "gram", 1000, 100, "ACTIVE"]);
  await run("INSERT INTO stock_movements (ingredient_id,type,quantity,reason) VALUES (?,?,?,?)",
    [flour.id, "IN", 3000, "Saldo awal"]);
  await run("INSERT INTO stock_movements (ingredient_id,type,quantity,reason) VALUES (?,?,?,?)",
    [butter.id, "IN", 1000, "Saldo awal"]);

  await run("INSERT INTO recipes (product_id,ingredient_id,batch_quantity,ingredient_quantity,unit) VALUES (?,?,?,?,?)",
    [1, flour.id, 14, 500, "gram"]);
  await run("INSERT INTO recipes (product_id,ingredient_id,batch_quantity,ingredient_quantity,unit) VALUES (?,?,?,?,?)",
    [3, butter.id, 14, 300, "gram"]);

  await run("INSERT INTO employees (name,commission_method,commission_rate,status) VALUES (?,?,?,?)",
    ["Budi", "PERCENTAGE", 5, "ACTIVE"]);
  console.log("Seed data created.");
}

seed()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => close());
