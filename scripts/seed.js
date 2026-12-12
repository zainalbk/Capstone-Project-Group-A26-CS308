require("dotenv").config();
const bcrypt = require("bcryptjs");
const { db, run, get, all, close } = require("../src/db");

async function seedSyntheticHistory() {
  const existingOrders = await get("SELECT COUNT(*) AS count FROM orders");
  if (Number(existingOrders.count)) return;

  const products = await all(
    "SELECT id,name,selling_price,quota_limit FROM products WHERE status='ACTIVE' ORDER BY id"
  );
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const customers = ["Pelanggan Demo A", "Pelanggan Demo B", "Pelanggan Demo C"];

  for (let offset = 84, sample = 0; offset >= 1; offset--) {
    const delivery = new Date(today);
    delivery.setUTCDate(delivery.getUTCDate() - offset);
    if (![2, 5].includes(delivery.getUTCDay())) continue;

    const deliveryDate = delivery.toISOString().slice(0, 10);
    const orderDate = new Date(delivery);
    orderDate.setUTCDate(orderDate.getUTCDate() - 1);
    const week = Math.floor(offset / 7);
    const items = products.flatMap((product) => {
      const quota = Number(product.quota_limit);
      if (quota <= 0) return [];
      const name = product.name.toLowerCase();
      const pattern = name.includes("rustic")
        ? 1 + ((week + delivery.getUTCDay()) % 2)
        : name.includes("sokupan")
          ? 1 + ((week + delivery.getUTCDay()) % 3)
          : name.includes("paket alit")
            ? 4 + ((week + delivery.getUTCDay()) % 5)
            : 1 + ((week + delivery.getUTCDay()) % Math.min(quota, 4));
      const quantity = Math.min(quota, pattern);
      return [{ ...product, quantity, subtotal: Number(product.selling_price) * quantity }];
    });
    if (!items.length) continue;

    const totalPrice = items.reduce((total, item) => total + item.subtotal, 0);
    const result = await run(
      `INSERT INTO orders
       (customer_name,order_date,delivery_date,delivery_method,status,total_price,notes,inventory_status)
       VALUES (?,?,?,?,?,?,?,?)`,
      [customers[sample % customers.length], orderDate.toISOString().slice(0, 10), deliveryDate,
       "Data sintetis", "completed", totalPrice, "Transaksi sintetis untuk demo prediksi", "SUFFICIENT"]
    );
    for (const item of items) {
      await run(
        "INSERT INTO order_items (order_id,product_id,quantity,unit_price,subtotal) VALUES (?,?,?,?,?)",
        [result.id, item.id, item.quantity, item.selling_price, item.subtotal]
      );
    }
    await run(
      "INSERT INTO sales_records (order_id,sale_date,total_revenue,transaction_info) VALUES (?,?,?,?)",
      [result.id, deliveryDate, totalPrice, "Data sintetis historis"]
    );
    sample++;
  }
}

async function seed() {
  const existingOwner = await get("SELECT id FROM users WHERE role='OWNER' LIMIT 1");
  if (existingOwner) {
    await seedSyntheticHistory();
    console.log("Seed skipped: owner already exists; synthetic history is only created for an empty order table.");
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
  await seedSyntheticHistory();
  console.log("Seed data created.");
}

seed()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => close());
