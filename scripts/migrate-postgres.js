require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");
const { getPostgresSslConfig, secureConnectionString } = require("../src/postgres-config");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required to migrate the Supabase Postgres database.");
}

const pool = new Pool({
  connectionString: secureConnectionString(process.env.DATABASE_URL),
  ssl: getPostgresSslConfig(),
  max: 1
});
const schemaPath = path.join(__dirname, "..", "src", "database", "schema.postgres.sql");

async function migrate() {
  try {
    await pool.query(fs.readFileSync(schemaPath, "utf8"));
    console.log("Supabase Postgres schema migrated.");
  } finally {
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
