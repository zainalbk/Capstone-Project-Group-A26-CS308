const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const bcrypt = require("bcryptjs");

process.env.DATABASE_PATH = "./test/test.db";
process.env.DATABASE_URL = "";
process.env.SUPABASE_URL = "";
process.env.SUPABASE_SERVICE_ROLE_KEY = "";
process.env.JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";
process.env.NODE_ENV = "test";
process.env.GEMINI_API_KEY = "";
process.env.GENAI_API_KEY = "";
process.env.PAYMENT_PROOF_DIRECTORY = path.resolve("./test/payment-proofs");
process.env.STOREFRONT_IMAGE_DIRECTORY = path.resolve("./test/storefront-images");

const dbModule = require("../src/db");
const app = require("../src/app");
const { handler: netlifyHandler } = require("../netlify/functions/api");

test("Postgres adapter translates placeholders and SQLite-only expressions", () => {
  assert.equal(
    dbModule.postgresQuery("SELECT * FROM orders WHERE id=? AND status=?"),
    "SELECT * FROM orders WHERE id=$1 AND status=$2"
  );
  assert.equal(
    dbModule.postgresQuery("SELECT date('now','+7 hours'),CAST(strftime('%w',o.delivery_date) AS INTEGER)"),
    "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date,EXTRACT(DOW FROM o.delivery_date::date)::integer"
  );
  assert.equal(
    dbModule.postgresQuery("INSERT OR IGNORE INTO sales_records (order_id) VALUES (?)"),
    "INSERT INTO sales_records (order_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id"
  );
});

test("Postgres connection configuration preserves TLS verification over URL sslmode", () => {
  const { getPostgresSslConfig, secureConnectionString } = require("../src/postgres-config");
  const connectionString = secureConnectionString(
    "postgresql://demo:password@db.example.test:6543/postgres?sslmode=require&application_name=tewiwi"
  );
  const parsed = new URL(connectionString);
  assert.equal(parsed.searchParams.has("sslmode"), false);
  assert.equal(parsed.searchParams.get("application_name"), "tewiwi");

  const previousCa = process.env.DATABASE_SSL_CA_BASE64;
  const previousCaFile = process.env.DATABASE_SSL_CA_FILE;
  const certificate = "-----BEGIN CERTIFICATE-----\nZGVtby1jZXJ0\n-----END CERTIFICATE-----";
  process.env.DATABASE_SSL_CA_BASE64 = Buffer.from(certificate).toString("base64");
  delete process.env.DATABASE_SSL_CA_FILE;
  try {
    assert.deepEqual(getPostgresSslConfig(), { rejectUnauthorized: true, ca: certificate });
  } finally {
    if (previousCa === undefined) delete process.env.DATABASE_SSL_CA_BASE64;
    else process.env.DATABASE_SSL_CA_BASE64 = previousCa;
    if (previousCaFile === undefined) delete process.env.DATABASE_SSL_CA_FILE;
    else process.env.DATABASE_SSL_CA_FILE = previousCaFile;
  }
});

async function resetDatabase() {
  const schema = fs.readFileSync(path.resolve("./src/database/schema.sql"), "utf8");
  dbModule.db.exec(schema);
  const productColumns = new Set(dbModule.db.prepare("PRAGMA table_info(products)").all().map((column) => column.name));
  const userColumns = new Set(dbModule.db.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
  if (!userColumns.has("token_version")) {
    dbModule.db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0");
  }
  if (!productColumns.has("description")) {
    dbModule.db.exec("ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  if (!productColumns.has("image_url")) {
    dbModule.db.exec("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  }
  const orderColumns = new Set(dbModule.db.prepare("PRAGMA table_info(orders)").all().map((column) => column.name));
  if (!orderColumns.has("customer_phone")) {
    dbModule.db.exec("ALTER TABLE orders ADD COLUMN customer_phone TEXT");
  }
  if (!orderColumns.has("delivery_address")) {
    dbModule.db.exec("ALTER TABLE orders ADD COLUMN delivery_address TEXT");
  }
  if (!orderColumns.has("payment_proof_filename")) {
    dbModule.db.exec("ALTER TABLE orders ADD COLUMN payment_proof_filename TEXT");
  }
  if (!orderColumns.has("cancellation_reason")) {
    dbModule.db.exec("ALTER TABLE orders ADD COLUMN cancellation_reason TEXT");
  }
  dbModule.db.exec("PRAGMA foreign_keys=OFF");
  for (const table of ["operational_insight_history","sales_records","commissions","employees","stock_movements","order_items","orders","recipes","ingredients","products","users"]) {
    dbModule.db.exec(`DELETE FROM ${table}`);
  }
  dbModule.db.exec("DELETE FROM business_settings");
  dbModule.db.exec("DELETE FROM storefront_settings");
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
  await dbModule.run("INSERT INTO products (name,category,selling_price,quota_limit,status) VALUES (?,?,?,?,?)",
    ["Sokupan", "Roti", 60000, 3, "ACTIVE"]);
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

test("Netlify function parses Fetch API request bodies", async () => {
  await resetDatabase();
  const response = await netlifyHandler(new Request(
    "https://tewiwi.test/.netlify/functions/api/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "owner@test.local", password: "Password123!" })
    }
  ), { ip: "127.0.0.1" });

  const responseBody = await response.text();
  assert.equal(response.status, 200, responseBody);
  const result = JSON.parse(responseBody);
  assert.equal(result.success, true);
  assert.equal(result.data.user.email, "owner@test.local");
});

test("health and authentication protect the API", async () => {
  await resetDatabase();
  const root = await request(app).get("/");
  assert.equal(root.status, 200);
  assert.equal(root.headers["x-content-type-options"], "nosniff");
  assert.equal(root.headers["x-frame-options"], "DENY");
  assert.equal(root.headers["x-powered-by"], undefined);
  assert.match(root.headers["content-type"], /text\/html/);
  assert.match(root.text, /\/images\/tewiwi-icon\.jpeg/);
  assert.match(root.text, /href="\/pesan\.html"/);
  assert.match(root.text, /id="store-menu-products"/);
  assert.match(root.text, />gambar kosong</);
  assert.match(root.text, /id="change-password-button"/);
  assert.match(root.text, /id="change-password-form"/);
  assert.match(root.text, /id="login-form" class="stack-form" autocomplete="off"/);
  assert.match(root.text, /name="email" type="email" autocomplete="off" required/);
  assert.match(root.text, /name="password" type="password" autocomplete="off" required/);
  assert.doesNotMatch(root.text, /value="owner@tewiwi\.test"/);
  assert.doesNotMatch(root.text, /value="Admin123!"/);
  const orderPage = await request(app).get("/pesan.html");
  assert.equal(orderPage.status, 200);
  assert.match(orderPage.text, /id="customer-order-form"/);
  assert.match(orderPage.text, /payment_proof/);
  const health = await request(app).get("/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.data.payment_proof_mode, "multipart");
  const proofUploadMode = await request(app).post("/orders/payment-proof/upload-url")
    .send({ content_type: "image/png", size: 128 });
  assert.equal(proofUploadMode.status, 200);
  assert.equal(proofUploadMode.body.data.mode, "multipart");
  const invalidProofUpload = await request(app).post("/orders/payment-proof/upload-url")
    .send({ content_type: "text/plain", size: 128 });
  assert.equal(invalidProofUpload.status, 400);
  const protectedResponse = await request(app).get("/products");
  assert.equal(protectedResponse.status, 401);
  const badLogin = await request(app).post("/auth/login").send({
    email: "owner@test.local",
    password: "wrong"
  });
  assert.equal(badLogin.status, 401);
});

test("users can change their password and the previous password and sessions are revoked", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };

  const wrongCurrentPassword = await request(app).post("/auth/change-password").set(auth).send({
    current_password: "WrongPassword123!",
    new_password: "AnotherPassword123!"
  });
  assert.equal(wrongCurrentPassword.status, 400);
  assert.equal((await request(app).get("/products").set(auth)).status, 200);

  const tooShort = await request(app).post("/auth/change-password").set(auth).send({
    current_password: "Password123!",
    new_password: "Short123!"
  });
  assert.equal(tooShort.status, 400);

  const changed = await request(app).post("/auth/change-password").set(auth).send({
    current_password: "Password123!",
    new_password: "AnotherPassword123!"
  });
  assert.equal(changed.status, 200);
  assert.equal((await request(app).get("/products").set(auth)).status, 401);

  const oldPasswordLogin = await request(app).post("/auth/login").send({
    email: "owner@test.local",
    password: "Password123!"
  });
  assert.equal(oldPasswordLogin.status, 401);

  const newPasswordLogin = await request(app).post("/auth/login").send({
    email: "owner@test.local",
    password: "AnotherPassword123!"
  });
  assert.equal(newPasswordLogin.status, 200);
});

test("staff orders retain contact details and cancellation reason", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const orderDate = new Date().toISOString().slice(0, 10);
  const deliveryDate = new Date();
  deliveryDate.setUTCHours(0, 0, 0, 0);
  do {
    deliveryDate.setUTCDate(deliveryDate.getUTCDate() + 1);
  } while (![2, 5].includes(deliveryDate.getUTCDay()));
  const order = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan Manual",
    customer_phone: "0812-3456-7890",
    delivery_address: "Jl. Contoh No. 10",
    order_date: orderDate,
    delivery_date: deliveryDate.toISOString().slice(0, 10),
    delivery_method: "Kurir Internal",
    items: [{ product_id: 1, quantity: 1 }]
  });
  assert.equal(order.status, 201);
  const cancelled = await request(app).patch(`/orders/${order.body.data.order_id}/status`).set(auth).send({
    status: "cancelled",
    cancellation_reason: "Pelanggan membatalkan sebelum produksi"
  });
  assert.equal(cancelled.status, 200);
  const detail = await request(app).get(`/orders/${order.body.data.order_id}`).set(auth);
  assert.equal(detail.body.data.customer_phone, "0812-3456-7890");
  assert.equal(detail.body.data.delivery_address, "Jl. Contoh No. 10");
  assert.equal(detail.body.data.cancellation_reason, "Pelanggan membatalkan sebelum produksi");
});

test("logout revokes the existing JWT and rate limiting blocks repeated requests", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  assert.equal((await request(app).get("/products").set(auth)).status, 200);
  assert.equal((await request(app).get("/products").set(auth)).headers["cache-control"], "no-store");
  assert.equal((await request(app).post("/auth/logout").set(auth)).status, 200);
  const revoked = await request(app).get("/products").set(auth);
  assert.equal(revoked.status, 401);
  const adminLogin = await request(app).post("/auth/login").send({
    email: "admin@test.local",
    password: "Password123!"
  });
  assert.equal(adminLogin.status, 200);
  const adminDenied = await request(app).post("/auth/users")
    .set({ Authorization: `Bearer ${adminLogin.body.data.token}` })
    .send({ name: "Unauthorized", email: "unauthorized@test.local", password: "AnotherPassword123", role: "ADMIN" });
  assert.equal(adminDenied.status, 403);

  const express = require("express");
  const { createRateLimiter } = require("../src/middleware/rateLimit");
  const limitedApp = express();
  limitedApp.get("/limited", createRateLimiter({
    windowMs: 60000,
    max: 2,
    message: "Too many requests."
  }), (_req, res) => res.json({ success: true }));
  assert.equal((await request(limitedApp).get("/limited")).status, 200);
  assert.equal((await request(limitedApp).get("/limited")).status, 200);
  const throttled = await request(limitedApp).get("/limited");
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers["retry-after"], "60");
});

test("public customer orders calculate prices and protect uploaded payment proofs", async (t) => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const product = await dbModule.get("SELECT id,selling_price FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1");
  const deliveryDate = new Date();
  deliveryDate.setHours(0, 0, 0, 0);
  do {
    deliveryDate.setDate(deliveryDate.getDate() + 1);
  } while (![2, 5].includes(deliveryDate.getDay()));
  const deliveryDateValue = [
    deliveryDate.getFullYear(),
    String(deliveryDate.getMonth() + 1).padStart(2, "0"),
    String(deliveryDate.getDate()).padStart(2, "0")
  ].join("-");
  const invalidDeliveryDate = new Date(deliveryDate);
  do {
    invalidDeliveryDate.setDate(invalidDeliveryDate.getDate() + 1);
  } while ([2, 5].includes(invalidDeliveryDate.getDay()));
  const invalidDeliveryDateValue = [
    invalidDeliveryDate.getFullYear(),
    String(invalidDeliveryDate.getMonth() + 1).padStart(2, "0"),
    String(invalidDeliveryDate.getDate()).padStart(2, "0")
  ].join("-");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/YQAAAABJRU5ErkJggg==",
    "base64"
  );
  const submitOrder = (overrides = {}) => {
    const fields = {
      customer_name: "Pelanggan Online",
      customer_phone: "+628123456789",
      delivery_address: "Jl. Contoh No. 12, Bandung",
      delivery_date: deliveryDateValue,
      delivery_method: "Kurir Instant (Dipesan oleh customer)",
      items: JSON.stringify([{ product_id: product.id, quantity: 2 }]),
      greeting_card: "true",
      ...overrides
    };
    let orderRequest = request(app).post("/orders/public");
    for (const [key, value] of Object.entries(fields)) orderRequest = orderRequest.field(key, value);
    return orderRequest.attach("payment_proof", png, { filename: "transfer.png", contentType: "image/png" });
  };

  const missingProof = await request(app).post("/orders/public")
    .field("customer_name", "Tanpa Bukti");
  assert.equal(missingProof.status, 400);

  const invalidDelivery = await submitOrder({ delivery_date: invalidDeliveryDateValue });
  assert.equal(invalidDelivery.status, 400);

  const response = await submitOrder();
  assert.equal(response.status, 201, response.body.message);
  const orderId = response.body.data.order_id;
  const order = await dbModule.get("SELECT * FROM orders WHERE id=?", [orderId]);
  assert.equal(order.status, "pending");
  assert.equal(order.total_price, Number(product.selling_price) * 2);
  assert.equal(order.customer_phone, "+628123456789");
  assert.equal(order.delivery_address, "Jl. Contoh No. 12, Bandung");
  assert.match(order.notes, /kartu ucapan/i);
  assert.match(order.payment_proof_filename, /^[a-f0-9]{48}\.png$/);
  t.after(() => fs.promises.unlink(path.join(process.env.PAYMENT_PROOF_DIRECTORY, order.payment_proof_filename)).catch(() => {}));

  const trackedOrder = await request(app).post("/orders/public/track").send({
    order_number: `#TW-${String(orderId).padStart(4, "0")}`,
    customer_phone: "0812-3456-789"
  });
  assert.equal(trackedOrder.status, 200);
  assert.equal(trackedOrder.body.data.id, orderId);
  assert.equal(trackedOrder.body.data.status, "pending");
  assert.equal(trackedOrder.body.data.total_price, order.total_price);
  assert.equal(trackedOrder.body.data.items[0].quantity, 2);
  assert.equal(Object.hasOwn(trackedOrder.body.data, "customer_phone"), false);
  assert.equal(Object.hasOwn(trackedOrder.body.data, "customer_name"), false);
  assert.equal(Object.hasOwn(trackedOrder.body.data, "delivery_address"), false);
  assert.equal(Object.hasOwn(trackedOrder.body.data, "notes"), false);
  assert.equal(Object.hasOwn(trackedOrder.body.data, "payment_proof_filename"), false);

  const invalidTrackingRequest = await request(app).post("/orders/public/track").send({
    order_number: "not-an-order",
    customer_phone: "not-a-phone"
  });
  const mismatchedPhone = await request(app).post("/orders/public/track").send({
    order_number: `TW-${String(orderId).padStart(4, "0")}`,
    customer_phone: "0812-0000-000"
  });
  const unknownOrder = await request(app).post("/orders/public/track").send({
    order_number: "TW-999999999",
    customer_phone: "0812-3456-789"
  });
  assert.equal(invalidTrackingRequest.status, 400);
  assert.equal(mismatchedPhone.status, 404);
  assert.equal(unknownOrder.status, 404);
  assert.equal(mismatchedPhone.body.message, unknownOrder.body.message);

  const unauthorizedProof = await request(app).get(`/orders/${orderId}/payment-proof`);
  assert.equal(unauthorizedProof.status, 401);
  const proof = await request(app).get(`/orders/${orderId}/payment-proof`).set(auth);
  assert.equal(proof.status, 200);
  assert.match(proof.headers["content-type"], /image\/png/);
  assert.match(proof.headers["cache-control"], /private/);
  assert.equal((await request(app).get(`/payment-proofs/${order.payment_proof_filename}`)).status, 404);

  const visibleOrder = await request(app).get("/orders").set(auth);
  const storedOrder = visibleOrder.body.data.find((item) => item.id === orderId);
  assert.equal(storedOrder.items[0].subtotal, Number(product.selling_price) * 2);
});

test("public menu reflects product edits and safely accepts uploaded product images", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/YQAAAABJRU5ErkJggg==",
    "base64"
  );
  const created = await request(app).post("/products").set(auth)
    .field("name", "Blueberry Roll")
    .field("category", "Roti")
    .field("description", "Roti blueberry dengan cream cheese.")
    .field("selling_price", "27000")
    .field("quota_limit", "12")
    .attach("image", png, { filename: "blueberry.png", contentType: "image/png" });
  assert.equal(created.status, 201, created.body.message);

  const managed = await request(app).get("/products").set(auth);
  const product = managed.body.data.find((item) => item.name === "Blueberry Roll");
  assert.equal(product.description, "Roti blueberry dengan cream cheese.");
  assert.equal(product.selling_price, 27000);
  assert.match(product.image_url, /^\/uploads\/products\/[a-f0-9]+\.png$/);

  const publicMenu = await request(app).get("/products/public");
  assert.equal(publicMenu.status, 200);
  assert.ok(publicMenu.body.data.some((item) =>
    item.id === product.id && item.description === product.description && item.image_url === product.image_url
  ));
  const imageResponse = await request(app).get(product.image_url);
  assert.equal(imageResponse.status, 200);
  assert.match(imageResponse.headers["content-type"], /image\/png/);

  const updated = await request(app).put(`/products/${product.id}`).set(auth)
    .field("name", "Blueberry Roll Special")
    .field("category", "Roti")
    .field("description", "Isi blueberry dan cream cheese.")
    .field("selling_price", "29000")
    .field("quota_limit", "10");
  assert.equal(updated.status, 200);
  const updatedProduct = await dbModule.get("SELECT * FROM products WHERE id=?", [product.id]);
  assert.equal(updatedProduct.image_url, product.image_url);
  assert.equal(updatedProduct.description, "Isi blueberry dan cream cheese.");
  assert.equal((await request(app).get("/products/public")).body.data.some((item) =>
    item.name === "Blueberry Roll Special" && item.selling_price === 29000
  ), true);
  const imageUpdated = await request(app).put(`/products/${product.id}`).set(auth)
    .field("name", "Blueberry Roll Special")
    .field("category", "Roti")
    .field("description", "Isi blueberry dan cream cheese.")
    .field("selling_price", "29000")
    .field("quota_limit", "10")
    .attach("image", png, { filename: "blueberry-updated.png", contentType: "image/png" });
  assert.equal(imageUpdated.status, 200);
  const imageUpdatedProduct = await dbModule.get("SELECT image_url FROM products WHERE id=?", [product.id]);
  assert.notEqual(imageUpdatedProduct.image_url, product.image_url);
  assert.equal((await request(app).get(product.image_url)).status, 404);
  await fs.promises.unlink(path.resolve("public", imageUpdatedProduct.image_url.slice(1)));

  const rejected = await request(app).post("/products").set(auth)
    .field("name", "Unsafe")
    .field("category", "Roti")
    .field("selling_price", "1000")
    .field("quota_limit", "1")
    .attach("image", Buffer.from("<svg></svg>"), { filename: "unsafe.svg", contentType: "image/svg+xml" });
  assert.equal(rejected.status, 400);
});

test("public product availability reports remaining quota for a future delivery date", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const deliveryDate = new Date();
  deliveryDate.setUTCHours(0, 0, 0, 0);
  do {
    deliveryDate.setUTCDate(deliveryDate.getUTCDate() + 1);
  } while (![2, 5].includes(deliveryDate.getUTCDay()));
  const deliveryDateValue = deliveryDate.toISOString().slice(0, 10);
  const orderDate = new Date().toISOString().slice(0, 10);
  const product = await dbModule.get("SELECT id FROM products WHERE name='Rustic'");

  const confirmedOrder = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: orderDate,
    delivery_date: deliveryDateValue,
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: product.id, quantity: 1 }]
  });
  assert.equal(confirmedOrder.status, 201);

  const pendingOrder = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan lain",
    order_date: orderDate,
    delivery_date: deliveryDateValue,
    delivery_method: "Delivery",
    status: "pending",
    items: [{ product_id: product.id, quantity: 1 }]
  });
  assert.equal(pendingOrder.status, 201);

  const availability = await request(app)
    .get(`/products/public/availability?delivery_date=${deliveryDateValue}`);
  assert.equal(availability.status, 200);
  assert.equal(availability.body.data.delivery_date, deliveryDateValue);
  assert.equal(
    availability.body.data.products.find((item) => item.id === product.id).remaining_quota,
    1
  );

  const invalidDate = await request(app)
    .get(`/products/public/availability?delivery_date=${orderDate}`);
  assert.equal(invalidDate.status, 400);
});

test("storefront hero image is replaceable by staff and shown publicly", async (t) => {
  t.after(() => fs.promises.rm(process.env.STOREFRONT_IMAGE_DIRECTORY, { recursive: true, force: true }));
  await fs.promises.rm(process.env.STOREFRONT_IMAGE_DIRECTORY, { recursive: true, force: true });
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/YQAAAABJRU5ErkJggg==",
    "base64"
  );

  const initial = await request(app).get("/storefront/public");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.data.hero_image_url, "");
  const unauthorized = await request(app).put("/storefront/hero-image")
    .attach("image", png, { filename: "hero.png", contentType: "image/png" });
  assert.equal(unauthorized.status, 401);

  const uploaded = await request(app).put("/storefront/hero-image").set(auth)
    .attach("image", png, { filename: "hero.png", contentType: "image/png" });
  assert.equal(uploaded.status, 200, uploaded.body.message);
  const firstUrl = uploaded.body.data.hero_image_url;
  assert.match(firstUrl, /^\/uploads\/storefront\/[a-f0-9]+\.png$/);
  assert.equal((await request(app).get(firstUrl)).status, 200);
  assert.equal((await request(app).get("/storefront/public")).body.data.hero_image_url, firstUrl);

  const replaced = await request(app).put("/storefront/hero-image").set(auth)
    .attach("image", png, { filename: "hero-new.png", contentType: "image/png" });
  assert.equal(replaced.status, 200, replaced.body.message);
  const secondUrl = replaced.body.data.hero_image_url;
  assert.notEqual(secondUrl, firstUrl);
  assert.equal((await request(app).get(firstUrl)).status, 404);
  assert.equal((await request(app).get(secondUrl)).status, 200);

  const removed = await request(app).delete("/storefront/hero-image").set(auth);
  assert.equal(removed.status, 200);
  assert.equal((await request(app).get(secondUrl)).status, 404);
  assert.equal((await request(app).get("/storefront/public")).body.data.hero_image_url, "");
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

test("Paket Alit rejects a 25-box confirmed load against the 20-slot plan limit", async () => {
  await resetDatabase();
  await dbModule.run("UPDATE products SET quota_limit=20 WHERE name='Paket Alit'");
  const auth = { Authorization: `Bearer ${await login()}` };
  const first = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 2, quantity: 15 }]
  });
  assert.equal(first.status, 201);

  const exceeded = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan kedua",
    order_date: "2026-12-11",
    delivery_date: "2026-12-15",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 2, quantity: 10 }]
  });
  assert.equal(exceeded.status, 409);
  assert.match(exceeded.body.message, /Kuota Paket Alit terlampaui/);
  assert.equal(exceeded.body.data.booked, 15);
  assert.equal(exceeded.body.data.limit, 20);

  const emptyItems = await request(app).post("/orders").set(auth).send({
    customer_name: "Pesanan kosong",
    order_date: "2026-12-11",
    delivery_date: "2026-12-18",
    delivery_method: "Delivery",
    items: []
  });
  assert.equal(emptyItems.status, 400);
  const invalidDate = await request(app).post("/orders").set(auth).send({
    customer_name: "Tanggal tidak valid",
    order_date: "2026-12-11",
    delivery_date: "2026-02-31",
    delivery_method: "Delivery",
    items: [{ product_id: 3, quantity: 1 }]
  });
  assert.equal(invalidDate.status, 400);

  const sokupanFirst = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan",
    order_date: "2026-12-11",
    delivery_date: "2026-12-18",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 3, quantity: 3 }]
  });
  assert.equal(sokupanFirst.status, 201);
  const sokupanExceeded = await request(app).post("/orders").set(auth).send({
    customer_name: "Pelanggan kedua",
    order_date: "2026-12-11",
    delivery_date: "2026-12-18",
    delivery_method: "Delivery",
    status: "confirmed",
    items: [{ product_id: 3, quantity: 1 }]
  });
  assert.equal(sokupanExceeded.status, 409);
  assert.match(sokupanExceeded.body.message, /Kuota Sokupan terlampaui/);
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
  const shortages = JSON.parse((await dbModule.get(
    "SELECT inventory_shortages FROM orders WHERE id=?",
    [created.body.data.order_id]
  )).inventory_shortages);
  assert.ok(Math.abs(shortages[0].shortage - 571.4285714286) < 0.001);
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
  assert.equal(forecast.body.data.source, "baseline");
  assert.equal(forecast.body.data.predictions.length, 3);
  process.env.GENAI_API_URL = "";
  const insights = await request(app).post("/ai/insights").set(auth).send({});
  assert.equal(insights.status, 200);
  assert.equal(insights.body.data.source, "fallback");
  assert.match(insights.body.data.summary, /pesanan mendatang/);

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

test("operational insights can call Gemini and validates its JSON response", async () => {
  await resetDatabase();
  const token = await login();
  const originalFetch = global.fetch;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalLegacyApiKey = process.env.GENAI_API_KEY;
  const originalApiUrl = process.env.GENAI_API_URL;
  const originalModel = process.env.GEMINI_MODEL;
  let requestUrl;
  let requestOptions;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  process.env.GENAI_API_KEY = "test-legacy-gemini-key";
  process.env.GENAI_API_URL = "";
  process.env.GEMINI_MODEL = "gemini-test-model";
  global.fetch = async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          summary: "Ada satu pesanan mendatang.",
          recommendations: ["Periksa stok sebelum batch berikutnya."]
        }) }] } }]
      })
    };
  };

  try {
    process.env.GEMINI_API_KEY = "";
    const status = await request(app).get("/ai/status")
      .set({ Authorization: `Bearer ${token}` });
    assert.equal(status.status, 200);
    assert.equal(status.body.data.genai, true);
    assert.equal(status.body.data.genai_provider, "Gemini");
    assert.equal(JSON.stringify(status.body).includes("test-gemini-key"), false);

    process.env.GEMINI_API_KEY = "test-gemini-key";
    const insights = await request(app).post("/ai/insights")
      .set({ Authorization: `Bearer ${token}` })
      .send({});
    assert.equal(insights.status, 200);
    assert.equal(insights.body.data.source, "ai");
    assert.equal(insights.body.data.summary, "Ada satu pesanan mendatang.");
    assert.deepEqual(insights.body.data.recommendations, ["Periksa stok sebelum batch berikutnya."]);
    assert.equal(
      requestUrl,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent"
    );
    assert.equal(requestOptions.headers["x-goog-api-key"], "test-gemini-key");
    assert.equal(requestOptions.body.includes('"responseMimeType":"application/json"'), true);
  } finally {
    global.fetch = originalFetch;
    process.env.GEMINI_API_KEY = originalApiKey;
    process.env.GENAI_API_KEY = originalLegacyApiKey;
    process.env.GENAI_API_URL = originalApiUrl;
    process.env.GEMINI_MODEL = originalModel;
  }
});

test("operational insights reuse one summary per day and history is paginated", async () => {
  await resetDatabase();
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  process.env.GENAI_API_URL = "";
  process.env.GEMINI_API_KEY = "";
  process.env.GENAI_API_KEY = "";

  const first = await request(app).post("/ai/insights").set(auth).send({});
  const second = await request(app).post("/ai/insights").set(auth).send({});
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.body.data.source, "fallback");
  assert.ok(first.body.data.id);
  assert.ok(first.body.data.generated_at);
  assert.equal(second.body.data.id, first.body.data.id);

  const today = await request(app).get("/ai/insights/today").set(auth);
  assert.equal(today.status, 200);
  assert.equal(today.body.data.id, first.body.data.id);
  assert.equal(today.body.data.generated_on, first.body.data.generated_on);
  const sameDayCount = await dbModule.get(
    "SELECT COUNT(*) AS count FROM operational_insight_history WHERE generated_on=date('now','+7 hours')"
  );
  assert.equal(sameDayCount.count, 1);

  await dbModule.run(
    `INSERT INTO operational_insight_history (source,summary,recommendations_json,generated_on)
     VALUES ('fallback','Ringkasan kemarin','[]',date('now','+7 hours','-1 day'))`
  );
  await dbModule.run(
    `INSERT INTO operational_insight_history (source,summary,recommendations_json,generated_on)
     VALUES ('fallback','Ringkasan sebelumnya','[]',date('now','+7 hours','-2 days'))`
  );
  const latest = await request(app).get("/ai/insights/history?limit=2&offset=0").set(auth);
  assert.equal(latest.status, 200);
  assert.equal(latest.body.data.items.length, 2);
  assert.equal(latest.body.data.items[0].id, first.body.data.id);
  assert.equal(latest.body.data.items[0].source, "fallback");
  assert.equal(latest.body.data.pagination.total, 3);
  assert.equal(latest.body.data.pagination.has_more, true);

  const older = await request(app).get("/ai/insights/history?limit=2&offset=2").set(auth);
  assert.equal(older.status, 200);
  assert.equal(older.body.data.items[0].summary, "Ringkasan sebelumnya");
  assert.equal(older.body.data.pagination.has_more, false);
});

test("local regression forecast learns a rising weekday demand from 12 weeks", async () => {
  await resetDatabase();
  const token = await login();
  const product = await dbModule.get("SELECT id,selling_price FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1");
  const target = new Date("2026-12-15T00:00:00.000Z");
  for (let weeks = 12; weeks >= 1; weeks--) {
    const delivery = new Date(target);
    delivery.setUTCDate(delivery.getUTCDate() - weeks * 7);
    const deliveryDate = delivery.toISOString().slice(0, 10);
    const quantity = (13 - weeks) * 2;
    const order = await dbModule.run(
      "INSERT INTO orders (customer_name,order_date,delivery_date,delivery_method,status,total_price) VALUES (?,?,?,?,?,?)",
      ["Data historis", deliveryDate, deliveryDate, "Data sintetis", "completed", product.selling_price * quantity]
    );
    await dbModule.run(
      "INSERT INTO order_items (order_id,product_id,quantity,unit_price,subtotal) VALUES (?,?,?,?,?)",
      [order.id, product.id, quantity, product.selling_price, product.selling_price * quantity]
    );
  }

  const forecast = await request(app).post("/ai/predictions").set({ Authorization: `Bearer ${token}` }).send({
    delivery_date: "2026-12-15"
  });
  assert.equal(forecast.status, 200);
  assert.equal(forecast.body.data.history_available, true);
  assert.equal(forecast.body.data.training_dates, 12);
  const prediction = forecast.body.data.predictions.find((item) => item.product_id === product.id);
  assert.equal(prediction.predicted_quantity, 26);
  assert.equal(prediction.trend_per_week, 2);
});
