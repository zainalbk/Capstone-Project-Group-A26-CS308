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
  dbModule.db.exec("DELETE FROM business_settings");
  dbModule.db.exec("INSERT INTO business_settings (setting_key,setting_value) VALUES ('net_revenue_percentage',100)");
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

test("pending orders do not take confirmed quota slots", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const pending = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Kurir instan",
    status: "pending",
    items: [{ product_id: 1, quantity: 2 }]
  });
  assert.equal(pending.status, 201);
  const confirmed = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan lain",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Pick up",
    status: "confirmed",
    items: [{ product_id: 1, quantity: 2 }]
  });
  assert.equal(confirmed.status, 201);
});

test("editing a confirmed order reconciles stock and recorded revenue", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const created = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Paxel",
    status: "confirmed",
    items: [{ product_id: 2, quantity: 14 }]
  });
  assert.equal(created.status, 201);
  const updated = await request(app).put(`/orders/${created.body.data.order_id}`).set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-18",
    delivery_method: "Same day",
    status: "confirmed",
    items: [{ product_id: 2, quantity: 28 }]
  });
  assert.equal(updated.status, 200);
  const flour = await dbModule.get("SELECT stock FROM ingredients WHERE name='Tepung'");
  assert.equal(flour.stock, 2000);
  const sale = await dbModule.get("SELECT sale_date,total_revenue FROM sales_records WHERE order_id=?",
    [created.body.data.order_id]);
  assert.equal(sale.sale_date, "2026-12-18");
  assert.equal(sale.total_revenue, 4200000);
});

test("net revenue settings and local forecast are available", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const setting = await request(app).patch("/finance/settings").set(auth).send({
    net_revenue_percentage: 82.5
  });
  assert.equal(setting.status, 200);
  const revenue = await request(app).get("/finance/revenue").set(auth);
  assert.equal(revenue.body.data.summary.net_revenue_percentage, 82.5);
  assert.equal(revenue.body.data.summary.net_total, 0);

  process.env.ML_API_URL = "";
  const forecast = await request(app).post("/ai/predictions").set(auth).send({
    delivery_date: "2026-12-15"
  });
  assert.equal(forecast.status, 200);
  assert.equal(forecast.body.data.delivery_date, "2026-12-15");
  assert.equal(forecast.body.data.method, "weekday_linear_trend");
  assert.equal(forecast.body.data.history_available, false);
  assert.equal(forecast.body.data.predictions.length, 2);

  const createdEmployee = await request(app).post("/finance/employees").set(auth).send({
    name: "Budi",
    commission_method: "PERCENTAGE",
    commission_rate: 5,
    status: "ACTIVE"
  });
  assert.equal(createdEmployee.status, 201);
  const employeeId = createdEmployee.body.data.id;
  const updatedEmployee = await request(app).put(`/finance/employees/${employeeId}`).set(auth).send({
    name: "Budi",
    commission_method: "PERCENTAGE",
    commission_rate: 6,
    status: "ACTIVE"
  });
  assert.equal(updatedEmployee.status, 200);
  const order = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Pick up",
    status: "confirmed",
    items: [{ product_id: 1, quantity: 1 }]
  });
  assert.equal(order.status, 201);
  const commission = await request(app).post("/finance/commissions/calculate").set(auth).send({
    employee_id: employeeId,
    period: "2026-12",
    start_date: "2026-12-01",
    end_date: "2026-12-31"
  });
  assert.equal(commission.status, 201);
  assert.equal(commission.body.data.total, 2700);
});
