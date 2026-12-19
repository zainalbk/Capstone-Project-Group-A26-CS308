const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { get, run } = require("../db");
const { authenticate } = require("../middleware/auth");
const { createRateLimiter } = require("../middleware/rateLimit");

const router = express.Router();
const loginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "test" ? 1000 : 10,
  message: "Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit."
});

router.post("/login", loginRateLimit, async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email().max(254),
      password: z.string().min(1).max(128)
    }).parse(req.body);
    const user = await get("SELECT * FROM users WHERE email = ?", [body.email.toLowerCase()]);
    if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
      return res.status(401).json({ success: false, message: "Email atau password salah", data: null });
    }
    const token = jwt.sign(
      { sub: user.id, ver: user.token_version },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: "1h", issuer: "tewiwi-bakehouse", audience: "tewiwi-web" }
    );
    res.json({
      success: true,
      message: "Login berhasil",
      data: { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    next(error);
  }
});

router.post("/logout", authenticate, async (req, res, next) => {
  try {
    await run("UPDATE users SET token_version=token_version+1 WHERE id=?", [req.user.sub]);
    res.json({ success: true, message: "Sesi berhasil dicabut.", data: null });
  } catch (error) { next(error); }
});

router.post("/users", authenticate, async (req, res, next) => {
  try {
    if (req.user.role !== "OWNER") {
      return res.status(403).json({ success: false, message: "Hanya owner yang dapat membuat pengguna", data: null });
    }
    const body = z.object({
      name: z.string().trim().min(1).max(120),
      email: z.string().email().max(254),
      password: z.string().min(12).max(128),
      role: z.enum(["OWNER", "ADMIN"])
    }).parse(req.body);
    const passwordHash = await bcrypt.hash(body.password, 12);
    const result = await run(
      "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
      [body.name, body.email.toLowerCase(), passwordHash, body.role]
    );
    res.status(201).json({
      success: true,
      message: "Pengguna berhasil dibuat",
      data: { id: result.id, name: body.name, email: body.email.toLowerCase(), role: body.role }
    });
  } catch (error) {
    if (error.name === "ZodError") error.status = 400;
    if (error.code === "SQLITE_CONSTRAINT" || error.code === "23505") error.status = 409;
    next(error);
  }
});

module.exports = router;
