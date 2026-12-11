const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const databasePath = process.env.DATABASE_PATH || "./data/tewiwi.db";
const absolutePath = path.resolve(databasePath);
fs.mkdirSync(path.dirname(absolutePath), { recursive: true });

const db = new DatabaseSync(absolutePath);
db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA busy_timeout = 5000");

function run(sql, params = []) {
  try {
    const result = db.prepare(sql).run(...params);
    return Promise.resolve({ id: Number(result.lastInsertRowid), changes: Number(result.changes) });
  } catch (error) {
    return Promise.reject(error);
  }
}

function get(sql, params = []) {
  try {
    return Promise.resolve(db.prepare(sql).get(...params) || undefined);
  } catch (error) {
    return Promise.reject(error);
  }
}

function all(sql, params = []) {
  try {
    return Promise.resolve(db.prepare(sql).all(...params));
  } catch (error) {
    return Promise.reject(error);
  }
}

async function transaction(work) {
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
  try {
    db.close();
    return Promise.resolve();
  } catch (error) {
    return Promise.reject(error);
  }
}

module.exports = { db, run, get, all, transaction, close, absolutePath };
