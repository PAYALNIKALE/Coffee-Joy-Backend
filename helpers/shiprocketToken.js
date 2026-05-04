const db = require("../config/db");
const shiprocket = require("../config/shiprocket.js");

const getShiprocketToken = async () => {
  // 1. Check existing token
  const [rows] = await db.execute(
    "SELECT * FROM shiprocket_tokens ORDER BY id DESC LIMIT 1"
  );

  if (rows.length && new Date(rows[0].expires_at) > new Date()) {
    return rows[0].token;
  }

  // 2. Login
  const response = await shiprocket.post("/auth/login", {
    email: process.env.SHIPROCKET_EMAIL,
    password: process.env.SHIPROCKET_PASSWORD
  });

  const token = response.data.token;

  // 3. Save token (Shiprocket token valid ~10 days)
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 9);

  await db.execute(
    "INSERT INTO shiprocket_tokens (token, expires_at) VALUES (?, ?)",
    [token, expiresAt]
  );

  return token;
};

module.exports = getShiprocketToken;
