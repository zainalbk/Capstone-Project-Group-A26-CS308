const jwt = require("jsonwebtoken");
const { get } = require("../db");

async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Token autentikasi diperlukan", data: null });
  }

  let claims;
  try {
    claims = jwt.verify(header.slice(7), process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "tewiwi-bakehouse",
      audience: "tewiwi-web"
    });
  } catch (_error) {
    return res.status(401).json({ success: false, message: "Token tidak valid atau telah kedaluwarsa", data: null });
  }

  try {
    const user = await get("SELECT id,name,role,token_version FROM users WHERE id=?", [claims.sub]);
    if (!user || claims.ver !== user.token_version) {
      return res.status(401).json({ success: false, message: "Sesi telah dicabut. Silakan masuk kembali.", data: null });
    }
    req.user = { sub: user.id, name: user.name, role: user.role };
    next();
  } catch (error) { next(error); }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Akses ditolak untuk role ini", data: null });
    }
    next();
  };
}

module.exports = { authenticate, authorize };
