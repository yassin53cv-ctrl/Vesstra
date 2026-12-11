const webpush = require("web-push");
const { redis } = require("../lib/redis");

module.exports = async (req, res) => {
  const key = req.headers["x-admin-key"];
  if (!process.env.ADMIN_KEY || key !== process.env.ADMIN_KEY) return res.status(401).json({ error: "unauthorized" });

  try {
    const flat = (await redis(["HGETALL", "vestra:subs"])) || [];
    // HGETALL returns [field, value, field, value, ...]
    const entries = [];
    for (let i = 0; i < flat.length; i += 2) entries.push([flat[i], flat[i + 1]]);

    if (req.method === "GET") return res.status(200).json({ count: entries.length });
    if (req.method !== "POST") return res.status(405).json({ error: "method" });

    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const title = String(b.title || "").slice(0, 80);
    const body = String(b.body || "").slice(0, 300);
    if (!title || !body) return res.status(400).json({ error: "title and body required" });
    let url = String(b.url || "/");
    if (!/^\/|^https:\/\/vesstra\.vercel\.app/.test(url)) url = "/";
    const payload = JSON.stringify({ title, body, url, image: b.image && /^https:\/\//.test(b.image) ? b.image : undefined });

    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "https://vesstra.vercel.app",
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY
    );

    let sent = 0, removed = 0, failed = 0;
    for (let i = 0; i < entries.length; i += 50) {
      await Promise.all(entries.slice(i, i + 50).map(async ([id, raw]) => {
        try {
          await webpush.sendNotification(JSON.parse(raw), payload, { TTL: 86400 });
          sent++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) {
            removed++;
            await redis(["HDEL", "vestra:subs", id]).catch(() => {});
          } else failed++;
        }
      }));
    }
    res.status(200).json({ total: entries.length, sent, removed, failed });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
