const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const bcrypt = require("bcryptjs");

process.env.DATABASE_PATH = "./test/test.db";
process.env.JWT_SECRET = "test-secret";

const dbModule = require("../src/db");
const app = require("../src/app");

async function resetDatabase() {
  const schema = fs.readFileSync(path.resolve("./src/database/schema.sql"), "utf8");
  dbModule.db.exec(schema);
  dbModule.db.exec("PRAGMA foreign_keys=OFF");
  for (const table of ["sales_records","commissions","employees","stock_movements","order_items","orders","recipes","ingredients","products","users"]) {
    dbModule.db.exec(`DELETE FROM ${table}`);
  }
  dbModule.db.exec("DELETE FROM sqlite_sequence");
  dbModule.db.exec("PRAGMA foreign_keys=ON");
  const passwordHash = await bcrypt.hash("Password123!", 12);
  await dbModule.run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
    ["Owner", "owner@test.local", passwordHash, "OWNER"]);
  await dbModule.run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
    ["Admin", "admin@test.local", passwordHash, "ADMIN"]);
  const rustic = await dbModule.run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Rustic", "Roti", 45000, 2, "ACTIVE"]);
  const paketAlit = await dbModule.run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Paket Alit", "Roti", 150000, 100, "ACTIVE"]);
  await dbModule.run("INSERT INTO ingredients (name,unit,stock,minimum_stock,status) VALUES (?,?,?,?,?)",
    ["Tepung", "gram", 3000, 500, "ACTIVE"]);
  const flour = await dbModule.get("SELECT id FROM ingredients WHERE name='Tepung'");
  await dbModule.run("INSERT INTO recipes (product_id,ingredient_id,batch_quantity,ingredient_quantity,unit) VALUES (?,?,?,?,?)",
    [paketAlit.id, flour.id, 14, 500, "gram"]);
}

async function login() {
  const response = await request(app).post("/auth/login").send({
    email: "owner@test.local",
    password: "Password123!"
  });
  assert.equal(response.status, 200);
  return response.body.data.token;
}

test("health and authentication protect the API", async () => {
  await resetDatabase();
  const root = await request(app).get("/");
  assert.equal(root.status, 200);
  assert.match(root.headers["content-type"], /text\/html/);
  assert.match(root.text, /TEWIWI BAKEHOUSE/);
  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  const protectedResponse = await request(app).get("/products");
  assert.equal(protectedResponse.status, 401);
  const badLogin = await request(app).post("/auth/login").send({
    email: "owner@test.local",
    password: "wrong"
  });
  assert.equal(badLogin.status, 401);
});

test("quota is enforced per delivery date", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  for (const quantity of [1, 1]) {
    const response = await request(app).post("/orders").set(auth).send({
      customer_name: "Pelanggan",
      order_date: "2026-12-11",
      delivery_date: "2026-12-15",
      delivery_method: "Delivery",
      status: "confirmed",
      items: [{ product_id: 1, quantity }]
    });
    assert.equal(response.status, 201);
  }
  const exceeded = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 1, quantity: 1 }]
  });
  assert.equal(exceeded.status, 409);
  assert.match(exceeded.body.message, /Kuota Rustic terlampaui/);

  const duplicateItemsExceeded = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-20",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 1, quantity: 2 }, { product_id: 1, quantity: 1 }]
  });
  assert.equal(duplicateItemsExceeded.status, 409);

  const otherDate = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-18",
    delivery_method: "Pickup",
    status: "confirmed",
    items: [{ product_id: 1, quantity: 2 }]
  });
  assert.equal(otherDate.status, 201);
});

test("stock shortage is reported and confirmed stock is deducted once", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const created = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 2, quantity: 100 }]
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.inventory_status, "INSUFFICIENT");
  const flour = await dbModule.get("SELECT stock FROM ingredients WHERE name='Tepung'");
  assert.equal(flour.stock, 0);

  await request(app).patch(`/orders/${created.body.data.order_id}/status`).set(auth).send({ status: "completed" });
  const flourAgain = await dbModule.get("SELECT stock FROM ingredients WHERE name='Tepung'");
  assert.equal(flourAgain.stock, 0);
  const movements = await dbModule.all(
    "SELECT * FROM stock_movements WHERE order_id=? AND type='OUT'",
    [created.body.data.order_id]
  );
  assert.equal(movements.length, 1);

  await request(app).delete(`/orders/${created.body.data.order_id}`).set(auth);
  const flourRestored = await dbModule.get("SELECT stock FROM ingredients WHERE name='Tepung'");
  assert.equal(flourRestored.stock, 3000);
});
