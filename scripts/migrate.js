require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { db, close, absolutePath } = require("../src/db");

const schemaPath = path.join(__dirname, "..", "src", "database", "schema.sql");
const schema = fs.readFileSync(schemaPath, "utf8");

try {
  db.exec(schema);
const userColumns = new Set(db.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
if (!userColumns.has("token_version")) {
  db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0");
}
  const productColumns = new Set(db.prepare("PRAGMA table_info(products)").all().map((column) => column.name));
  if (!productColumns.has("description")) {
    db.exec("ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }
  if (!productColumns.has("image_url")) {
    db.exec("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  }
  const orderColumns = new Set(db.prepare("PRAGMA table_info(orders)").all().map((column) => column.name));
  if (!orderColumns.has("customer_phone")) {
    db.exec("ALTER TABLE orders ADD COLUMN customer_phone TEXT");
  }
  if (!orderColumns.has("delivery_address")) {
    db.exec("ALTER TABLE orders ADD COLUMN delivery_address TEXT");
  }
  if (!orderColumns.has("payment_proof_filename")) {
    db.exec("ALTER TABLE orders ADD COLUMN payment_proof_filename TEXT");
  }
  if (!orderColumns.has("cancellation_reason")) {
    db.exec("ALTER TABLE orders ADD COLUMN cancellation_reason TEXT");
  }
  console.log(`Database migrated: ${absolutePath}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  close().catch(() => {});
}
