const crypto = require("crypto");
const { redis } = require("../lib/redis");
const normPhone = require("../lib/phone");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const sub = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) ||
        !sub.keys || !sub.keys.p256dh || !sub.keys.auth || sub.endpoint.length > 1000) {
      return res.status(400).json({ error: "bad subscription" });
    }
    const id = crypto.createHash("sha256").update(sub.endpoint).digest("hex");
    const lang = sub.lang === "en" ? "en" : "ar";
    const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, lang, t: Date.now() };
    await redis(["HSET", "vestra:subs", id, JSON.stringify(clean)]);
    const p = normPhone(sub.phone);
    if (p.length >= 9 && p.length <= 15) await redis(["SADD", "vestra:phone:" + p, id]);
    res.status(200).json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
