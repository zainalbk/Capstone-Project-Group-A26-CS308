const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const { get, run } = require("../db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.post("/login", async (req, res, next) => {
  try {
    const body = z.object({
      email: z.string().email(),
      password: z.string().min(1)
    }).parse(req.body);
    const user = await get("SELECT * FROM users WHERE email = ?", [body.email.toLowerCase()]);
    if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
      return res.status(401).json({ success: false, message: "Email atau password salah", data: null });
    }
    const token = jwt.sign(
      { sub: user.id, name: user.name, role: user.role },
      process.env.JWT_SECRET || "development-only-secret",
      { expiresIn: "8h" }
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

router.post("/logout", authenticate, (_req, res) => {
  res.json({ success: true, message: "Logout berhasil. Hapus token di klien.", data: null });
});

router.post("/users", authenticate, async (req, res, next) => {
  try {
    if (req.user.role !== "OWNER") {
      return res.status(403).json({ success: false, message: "Hanya owner yang dapat membuat pengguna", data: null });
    }
    const body = z.object({
      name: z.string().trim().min(1),
      email: z.string().email(),
      password: z.string().min(8),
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
    if (error.code === "SQLITE_CONSTRAINT") error.status = 409;
    next(error);
  }
});

module.exports = router;
