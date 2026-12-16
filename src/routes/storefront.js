const express = require("express");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { get, run } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
const uploadDirectory = path.resolve(
  process.env.STOREFRONT_IMAGE_DIRECTORY || path.join(__dirname, "..", "..", "public", "uploads", "storefront")
);
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    if (!imageTypes.has(file.mimetype)) {
      return callback(Object.assign(new Error("Gambar harus berformat JPG, PNG, atau WebP."), { status: 400 }));
    }
    callback(null, true);
  }
});

function receiveImage(req, res, next) {
  imageUpload.single("image")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") error.status = 413;
    else if (!error.status) error.status = 400;
    next(error);
  });
}

async function saveImage(file) {
  const buffer = file.buffer;
  let extension;
  if (file.mimetype === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    extension = "jpg";
  } else if (file.mimetype === "image/png" &&
      buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    extension = "png";
  } else if (file.mimetype === "image/webp" &&
      buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    extension = "webp";
  } else {
    throw Object.assign(new Error("Isi file tidak sesuai dengan format gambar yang diizinkan."), { status: 400 });
  }

  await fs.promises.mkdir(uploadDirectory, { recursive: true });
  const filename = `${crypto.randomBytes(16).toString("hex")}.${extension}`;
  await fs.promises.writeFile(path.join(uploadDirectory, filename), buffer, { flag: "wx" });
  return `/uploads/storefront/${filename}`;
}

function storedImagePath(imageUrl) {
  const prefix = "/uploads/storefront/";
  if (!imageUrl || !imageUrl.startsWith(prefix)) return null;
  const filename = imageUrl.slice(prefix.length);
  if (!filename || path.basename(filename) !== filename) return null;
  return path.join(uploadDirectory, filename);
}

async function removeStoredImage(imageUrl) {
  const imagePath = storedImagePath(imageUrl);
  if (!imagePath) return;
  try {
    await fs.promises.unlink(imagePath);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not remove storefront image:", error);
  }
}

router.get("/public", async (_req, res, next) => {
  try {
    const setting = await get(
      "SELECT setting_value FROM storefront_settings WHERE setting_key='hero_image_url'"
    );
    res.json({
      success: true,
      message: "Pengaturan etalase",
      data: { hero_image_url: setting?.setting_value || "" }
    });
  } catch (error) { next(error); }
});

router.use(authenticate);

router.put("/hero-image", authorize("OWNER", "ADMIN"), receiveImage, async (req, res, next) => {
  let imageUrl = "";
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Pilih foto utama terlebih dahulu", data: null });
    }
    imageUrl = await saveImage(req.file);
    const previous = await get(
      "SELECT setting_value FROM storefront_settings WHERE setting_key='hero_image_url'"
    );
    await run(
      `INSERT INTO storefront_settings (setting_key,setting_value) VALUES ('hero_image_url',?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value`,
      [imageUrl]
    );
    await removeStoredImage(previous?.setting_value);
    res.json({
      success: true,
      message: "Foto utama beranda diperbarui",
      data: { hero_image_url: imageUrl }
    });
  } catch (error) {
    if (imageUrl) await removeStoredImage(imageUrl);
    next(error);
  }
});

router.delete("/hero-image", authorize("OWNER", "ADMIN"), async (_req, res, next) => {
  try {
    const previous = await get(
      "SELECT setting_value FROM storefront_settings WHERE setting_key='hero_image_url'"
    );
    await run("DELETE FROM storefront_settings WHERE setting_key='hero_image_url'");
    await removeStoredImage(previous?.setting_value);
    res.json({
      success: true,
      message: "Foto utama beranda dihapus",
      data: { hero_image_url: "" }
    });
  } catch (error) { next(error); }
});

module.exports = { router, uploadDirectory };
