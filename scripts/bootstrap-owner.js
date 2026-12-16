require("dotenv").config();
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const { get, run, close } = require("../src/db");

async function bootstrapOwner() {
  const credentials = z.object({
    OWNER_EMAIL: z.string().email().max(254),
    OWNER_PASSWORD: z.string().min(16).max(128),
    OWNER_NAME: z.string().trim().min(1).max(120).default("Owner")
  }).parse(process.env);
  const email = credentials.OWNER_EMAIL.toLowerCase();
  const existingOwner = await get("SELECT id,email,password_hash FROM users WHERE role='OWNER' ORDER BY id LIMIT 1");
  const seededDemoOwner = existingOwner
    ? existingOwner.email === "owner@tewiwi.test" && await bcrypt.compare("Admin123!", existingOwner.password_hash)
    : false;

  if (existingOwner && existingOwner.email !== email && !seededDemoOwner) {
    throw new Error("Owner sudah dikonfigurasi dengan email berbeda; ubah akun melalui dashboard, bukan bootstrap.");
  }

  const passwordHash = await bcrypt.hash(credentials.OWNER_PASSWORD, 12);
  if (!existingOwner) {
    await run("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'OWNER')",
      [credentials.OWNER_NAME, email, passwordHash]);
  } else if (seededDemoOwner) {
    await run(
      "UPDATE users SET name=?,email=?,password_hash=?,token_version=token_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [credentials.OWNER_NAME, email, passwordHash, existingOwner.id]
    );
  }

  await run("DELETE FROM users WHERE email='admin@tewiwi.test' AND role='ADMIN'");
  console.log(existingOwner ? "Owner bootstrap checked; demo administrator removed if present." : "Initial owner account created.");
}

bootstrapOwner()
  .catch((error) => {
    console.error(`Owner bootstrap failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => close().catch(() => {}));
