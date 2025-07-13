const admin = require("firebase-admin");
const verifyFBToken = async (req, res, next) => {
    // console.log("🧾 Incoming headers:", req.headers);
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).send({ message: "unauthorized" });

  const token = authHeader.split(" ")[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    console.log("✅ Verified user:", decoded.email);
    next();
  } catch (err) {
    res.status(403).send({ message: "forbidden" });
  }
};
module.exports = verifyFBToken;
