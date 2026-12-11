const webpush = require("web-push");
const { redis } = require("../lib/redis");
const normPhone = require("../lib/phone");

const MSG = {
  ar: {
    confirmed: ["تم تأكيد طلبك ✓", "طلبك رقم {id} اتأكد وجاري تجهيزه."],
    shipped: ["طلبك في الطريق 🚚", "طلبك رقم {id} اتشحن وهيوصلك قريب."],
    delivered: ["تم تسليم طلبك 🎉", "شكراً لتسوقك من VESTRA. نتمنى يعجبك!"],
    cancelled: ["تم إلغاء طلبك", "طلبك رقم {id} اتلغى. لو محتاج مساعدة كلمنا."]
  },
  en: {
    confirmed: ["Order confirmed ✓", "Your order {id} is confirmed and being prepared."],
    shipped: ["Your order is on the way 🚚", "Order {id} has been shipped and will reach you soon."],
    delivered: ["Order delivered 🎉", "Thanks for shopping with VESTRA. Enjoy!"],
    cancelled: ["Order cancelled", "Your order {id} was cancelled. Contact us if you need help."]
  }
};

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.ADMIN_KEY || req.headers["x-admin-key"] !== process.env.ADMIN_KEY) return res.status(401).json({ error: "unauthorized" });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const phone = normPhone(b.phone), status = String(b.status || ""), orderId = String(b.orderId || "").slice(0, 40);
    if (!phone || !MSG.ar[status]) return res.status(200).json({ skipped: true });

    // send each (order, status) at most once
    const first = await redis(["SET", "vestra:sent:" + orderId + ":" + status, "1", "NX", "EX", "2592000"]);
    if (!first) return res.status(200).json({ skipped: "duplicate" });

    const ids = (await redis(["SMEMBERS", "vestra:phone:" + phone])) || [];
    if (!ids.length) return res.status(200).json({ sent: 0, note: "no subscribers for this phone" });
    const raws = (await redis(["HMGET", "vestra:subs", ...ids])) || [];

    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://vesstra.vercel.app", process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);

    let sent = 0;
    await Promise.all(ids.map(async (id, i) => {
      if (!raws[i]) { await redis(["SREM", "vestra:phone:" + phone, id]).catch(() => {}); return; }
      const sub = JSON.parse(raws[i]);
      const [title, body] = MSG[sub.lang === "en" ? "en" : "ar"][status];
      const payload = JSON.stringify({ title, body: body.replace("{id}", orderId), url: "/", lang: sub.lang });
      try { await webpush.sendNotification(sub, payload, { TTL: 86400 }); sent++; }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await redis(["HDEL", "vestra:subs", id]).catch(() => {});
          await redis(["SREM", "vestra:phone:" + phone, id]).catch(() => {});
        }
      }
    }));
    res.status(200).json({ sent });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
