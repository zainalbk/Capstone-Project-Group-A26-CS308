const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { isPostgres } = require("./db");

const supabaseUrl = process.env.SUPABASE_URL || "";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const hasSupabaseSetting = Boolean(supabaseUrl || serviceRoleKey);

if (Boolean(supabaseUrl) !== Boolean(serviceRoleKey) || (isPostgres && !hasSupabaseSetting)) {
  throw new Error("Supabase URL and service-role key are required together when using Postgres.");
}

if (hasSupabaseSetting) {
  const parsedUrl = new URL(supabaseUrl);
  if (parsedUrl.protocol !== "https:" && process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("SUPABASE_URL must use HTTPS outside development and tests.");
  }
}

const publicBucket = "public-images";
const paymentProofBucket = "payment-proofs";
const proofMimeTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"]
]);

function isSupabaseStorageConfigured() {
  return hasSupabaseSetting;
}

function getPaymentProofMode() {
  return hasSupabaseSetting ? "signed-upload" : "multipart";
}

function extensionForImage(file) {
  const { buffer, mimetype } = file;
  if (mimetype === "image/jpeg" && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (mimetype === "image/png" &&
      buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (mimetype === "image/webp" &&
      buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  throw Object.assign(new Error("Isi file tidak sesuai dengan format gambar yang diizinkan."), { status: 400 });
}

function storageHeaders(extra = {}) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    ...extra
  };
}

async function requestStorage(endpoint, options = {}) {
  const response = await fetch(new URL(`/storage/v1${endpoint}`, supabaseUrl), {
    ...options,
    headers: storageHeaders(options.headers)
  });
  if (!response.ok) {
    const detail = await response.text();
    const error = new Error(`Supabase Storage returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`);
    error.storageStatus = response.status;
    error.status = response.status >= 400 && response.status < 500 ? 502 : 503;
    throw error;
  }
  return response;
}

function publicImageUrl(objectPath) {
  return new URL(
    `/storage/v1/object/public/${publicBucket}/${objectPath.split("/").map(encodeURIComponent).join("/")}`,
    supabaseUrl
  ).toString();
}

async function savePublicImage(file, options) {
  const extension = extensionForImage(file);
  const filename = `${crypto.randomBytes(16).toString("hex")}.${extension}`;
  if (hasSupabaseSetting) {
    const objectPath = `${options.folder}/${filename}`;
    await requestStorage(`/object/${publicBucket}/${objectPath}`, {
      method: "POST",
      headers: { "Content-Type": file.mimetype, "x-upsert": "false" },
      body: file.buffer
    });
    return publicImageUrl(objectPath);
  }
  await fs.promises.mkdir(options.localDirectory, { recursive: true });
  await fs.promises.writeFile(path.join(options.localDirectory, filename), file.buffer, { flag: "wx" });
  return `${options.localUrlPrefix}${filename}`;
}

async function removePublicImage(imageUrl, options) {
  if (!imageUrl) return;
  if (hasSupabaseSetting) {
    let url;
    try {
      url = new URL(imageUrl);
    } catch {
      return;
    }
    const prefix = `/storage/v1/object/public/${publicBucket}/`;
    if (url.origin !== new URL(supabaseUrl).origin || !url.pathname.startsWith(prefix)) return;
    const objectPath = url.pathname.slice(prefix.length).split("/").map(decodeURIComponent).join("/");
    if (!objectPath.startsWith(`${options.folder}/`)) return;
    await requestStorage(`/object/${publicBucket}/${objectPath.split("/").map(encodeURIComponent).join("/")}`, {
      method: "DELETE"
    });
    return;
  }
  if (!imageUrl.startsWith(options.localUrlPrefix)) return;
  const filename = imageUrl.slice(options.localUrlPrefix.length);
  if (!filename || path.basename(filename) !== filename) return;
  try {
    await fs.promises.unlink(path.join(options.localDirectory, filename));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function createPaymentProofUpload(contentType, size) {
  const extension = proofMimeTypes.get(contentType);
  if (!extension || !Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024) {
    throw Object.assign(new Error("Bukti pembayaran harus JPG, PNG, WebP, atau PDF dan maksimal 10 MB."), { status: 400 });
  }
  if (!hasSupabaseSetting) {
    return { mode: "multipart" };
  }

  const objectPath = `orders/${crypto.randomBytes(24).toString("hex")}.${extension}`;
  const response = await requestStorage(`/object/upload/sign/${paymentProofBucket}/${objectPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upsert: false })
  });
  const signed = await response.json();
  const signedUrl = signed.url || signed.signedUrl || signed.signedURL;
  if (typeof signedUrl !== "string") {
    throw new Error("Supabase Storage returned an invalid signed upload response.");
  }
  const signedPath = signedUrl.startsWith("/storage/v1/")
    ? signedUrl
    : `/storage/v1${signedUrl.startsWith("/") ? signedUrl : `/${signedUrl}`}`;
  const uploadUrl = signedUrl.startsWith("http")
    ? new URL(signedUrl)
    : new URL(signedPath, supabaseUrl);
  if (uploadUrl.origin !== new URL(supabaseUrl).origin) {
    throw new Error("Supabase Storage returned a signed URL for an unexpected origin.");
  }
  const token = signed.token || uploadUrl.searchParams.get("token");
  if (!token) throw new Error("Supabase Storage signed upload response did not contain a token.");
  if (!uploadUrl.searchParams.has("token")) uploadUrl.searchParams.set("token", token);
  return { mode: "signed-upload", object_path: objectPath, upload_url: uploadUrl.toString() };
}

function isValidPaymentProofPath(objectPath) {
  return typeof objectPath === "string" &&
    /^orders\/[a-f0-9]{48}\.(?:jpg|png|webp|pdf)$/.test(objectPath);
}

async function readPaymentProof(objectPath, localDirectory) {
  if (hasSupabaseSetting) {
    if (!isValidPaymentProofPath(objectPath)) return null;
    let response;
    try {
      response = await requestStorage(
        `/object/${paymentProofBucket}/${objectPath.split("/").map(encodeURIComponent).join("/")}`
      );
    } catch (error) {
      if (error.storageStatus === 404) return null;
      throw error;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw Object.assign(new Error("Bukti pembayaran melebihi batas 10 MB."), { status: 400 });
    }
    return buffer;
  }
  if (!objectPath || path.basename(objectPath) !== objectPath) return null;
  try {
    return await fs.promises.readFile(path.join(localDirectory, objectPath));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function removePaymentProof(objectPath, localDirectory) {
  if (!objectPath) return;
  if (hasSupabaseSetting) {
    if (!isValidPaymentProofPath(objectPath)) return;
    try {
      await requestStorage(
        `/object/${paymentProofBucket}/${objectPath.split("/").map(encodeURIComponent).join("/")}`,
        { method: "DELETE" }
      );
    } catch (error) {
      if (error.storageStatus !== 404) throw error;
    }
    return;
  }
  if (path.basename(objectPath) !== objectPath) return;
  try {
    await fs.promises.unlink(path.join(localDirectory, objectPath));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

module.exports = {
  createPaymentProofUpload,
  getPaymentProofMode,
  isSupabaseStorageConfigured,
  isValidPaymentProofPath,
  readPaymentProof,
  removePaymentProof,
  removePublicImage,
  savePublicImage
};
