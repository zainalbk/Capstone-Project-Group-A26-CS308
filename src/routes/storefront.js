const express = require("express");
const multer = require("multer");
const path = require("path");
const { get, run } = require("../db");
const { authenticate, authorize } = require("../middleware/auth");
const { removePublicImage, savePublicImage } = require("../storage");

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
  return savePublicImage(file, {
    folder: "storefront",
    localDirectory: uploadDirectory,
    localUrlPrefix: "/uploads/storefront/"
  });
}

async function removeStoredImage(imageUrl) {
  await removePublicImage(imageUrl, {
    folder: "storefront",
    localDirectory: uploadDirectory,
    localUrlPrefix: "/uploads/storefront/"
  });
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
