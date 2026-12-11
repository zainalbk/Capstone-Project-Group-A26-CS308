require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { db, close, absolutePath } = require("../src/db");

const schemaPath = path.join(__dirname, "..", "src", "database", "schema.sql");
const schema = fs.readFileSync(schemaPath, "utf8");

try {
  db.exec(schema);
  console.log(`Database migrated: ${absolutePath}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  close().catch(() => {});
}
