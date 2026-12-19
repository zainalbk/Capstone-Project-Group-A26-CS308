const fs = require("node:fs");
const path = require("node:path");

function secureConnectionString(connectionString) {
  const url = new URL(connectionString);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must be a PostgreSQL connection string.");
  }
  for (const option of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) {
    url.searchParams.delete(option);
  }
  return url.toString();
}

function getPostgresSslConfig() {
  const certificateBase64 = process.env.DATABASE_SSL_CA_BASE64 || "";
  const certificateFile = process.env.DATABASE_SSL_CA_FILE || "";
  if (certificateBase64 && certificateFile) {
    throw new Error("Set only one of DATABASE_SSL_CA_BASE64 or DATABASE_SSL_CA_FILE.");
  }
  if (!certificateBase64 && !certificateFile) {
    throw new Error("Set DATABASE_SSL_CA_FILE or DATABASE_SSL_CA_BASE64 to the Supabase database root certificate.");
  }

  const ca = certificateBase64
    ? Buffer.from(certificateBase64, "base64").toString("utf8")
    : fs.readFileSync(path.resolve(process.cwd(), certificateFile), "utf8");
  if (!ca.includes("-----BEGIN CERTIFICATE-----") || !ca.includes("-----END CERTIFICATE-----")) {
    throw new Error("The Supabase database root certificate is not valid PEM data.");
  }
  return { rejectUnauthorized: true, ca };
}

module.exports = { getPostgresSslConfig, secureConnectionString };
