const fs = require("fs");
const path = require("path");
const { AsyncLocalStorage } = require("async_hooks");

const isPostgres = Boolean(process.env.DATABASE_URL);
if (process.env.NETLIFY && !isPostgres) {
  throw new Error("DATABASE_URL is required for Netlify Functions; SQLite is for local development only.");
}
const transactionContext = new AsyncLocalStorage();
let db;
let pool;
let absolutePath = null;

if (isPostgres) {
  const { Pool } = require("pg");
  const { getPostgresSslConfig, secureConnectionString } = require("./postgres-config");
  pool = new Pool({
    connectionString: secureConnectionString(process.env.DATABASE_URL),
    ssl: getPostgresSslConfig(),
    max: process.env.NETLIFY ? 1 : 10,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000
  });
} else {
  const { DatabaseSync } = require("node:sqlite");
  const databasePath = process.env.DATABASE_PATH || "./data/tewiwi.db";
  absolutePath = path.resolve(databasePath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  db = new DatabaseSync(absolutePath);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
}

function postgresQuery(sql) {
  let parameterIndex = 0;
  let query = sql.replace(
    /CAST\(strftime\('%w',\s*o\.delivery_date\)\s+AS\s+INTEGER\)/gi,
    "EXTRACT(DOW FROM o.delivery_date::date)::integer"
  );
  query = query.replace(/date\('now','\+7 hours'\)/gi, "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date");
  const ignoreConflicts = /^\s*INSERT OR IGNORE INTO/i.test(query);
  query = query.replace(/^(\s*)INSERT OR IGNORE INTO/i, "$1INSERT INTO");
  query = query.replace(/\?/g, () => `$${++parameterIndex}`);
  if (ignoreConflicts && !/\bON\s+CONFLICT\b/i.test(query)) {
    query = query.replace(/;\s*$/, "") + " ON CONFLICT DO NOTHING";
  }
  const table = query.match(/^\s*INSERT\s+INTO\s+([a-z_]+)/i)?.[1]?.toLowerCase();
  if (
    table &&
    !["business_settings", "storefront_settings"].includes(table) &&
    !/\bRETURNING\b/i.test(query)
  ) {
    query = query.replace(/;\s*$/, "") + " RETURNING id";
  }
  return query;
}

async function run(sql, params = []) {
  if (isPostgres) {
    const client = transactionContext.getStore() || pool;
    const result = await client.query(postgresQuery(sql), params);
    return {
      id: result.rows[0]?.id === undefined ? undefined : Number(result.rows[0].id),
      changes: Number(result.rowCount)
    };
  }
  try {
    const result = db.prepare(sql).run(...params);
    return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
  } catch (error) {
    throw error;
  }
}

async function get(sql, params = []) {
  if (isPostgres) {
    const client = transactionContext.getStore() || pool;
    const result = await client.query(postgresQuery(sql), params);
    return result.rows[0] || undefined;
  }
  try {
    return db.prepare(sql).get(...params) || undefined;
  } catch (error) {
    throw error;
  }
}

async function all(sql, params = []) {
  if (isPostgres) {
    const client = transactionContext.getStore() || pool;
    const result = await client.query(postgresQuery(sql), params);
    return result.rows;
  }
  try {
    return db.prepare(sql).all(...params);
  } catch (error) {
    throw error;
  }
}

async function transaction(work) {
  if (isPostgres) {
    const client = await pool.connect();
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
          const result = await transactionContext.run(client, work);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            console.error("Postgres transaction rollback failed:", rollbackError);
          }
          if (error.code !== "40001" || attempt >= 2) throw error;
        }
      }
    } finally {
      client.release();
    }
  }
  await run("BEGIN IMMEDIATE");
  try {
    const result = await work();
    await run("COMMIT");
    return result;
  } catch (error) {
    await run("ROLLBACK").catch(() => {});
    throw error;
  }
}

function close() {
  if (isPostgres) return pool.end();
  try {
    db.close();
    return Promise.resolve();
  } catch (error) {
    return Promise.reject(error);
  }
}

module.exports = { db, run, get, all, transaction, close, absolutePath, isPostgres, postgresQuery };
