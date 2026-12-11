const jwt = require("jsonwebtoken");

function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Token autentikasi diperlukan", data: null });
  }

  try {
    req.user = jwt.verify(header.slice(7), process.env.JWT_SECRET || "development-only-secret");
    next();
  } catch (_error) {
    res.status(401).json({ success: false, message: "Token tidak valid atau telah kedaluwarsa", data: null });
  }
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
