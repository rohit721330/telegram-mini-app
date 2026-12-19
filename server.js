import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tbc } from "./tbc-adapter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));
const DEFAULT_BOT_ID = String(process.env.TBC_BOT_ID || "12317850");
const PORT = Number(process.env.PORT || 3000);

function auth(req, res, next) {
  const initData = req.body?.initData;
  if (typeof initData !== "string" || !initData) {
    return res.status(401).json({ error: "Open this Mini App inside Telegram." });
  }
  const rawBotId = req.body?.botId ?? req.body?.bot_id ?? DEFAULT_BOT_ID;
  const botId = String(rawBotId).trim();
  if (!/^\d{5,15}$/.test(botId)) {
    return res.status(400).json({ error: "Invalid Telegram bot ID." });
  }
  req.botId = botId;
  req.initData = initData;
  console.info("[API_AUTH] init_data_present", {path: req.path, botId, length: initData.length});
  next();
}

function admin(req, res, next) {
  if (!req.initData || !req.botId) return res.status(401).json({ error: "Authentication required." });
  console.info("[API_ADMIN] check_started", {path: req.path, botId: req.botId});
  tbc.isAdmin(req.botId, req.initData)
    .then(ok => {
      console.info("[API_ADMIN] check_finished", {path: req.path, botId: req.botId, allowed: ok});
      return ok ? next() : res.status(403).json({ error: "Admin access denied." });
    })
    .catch(error => {
      console.error("[API_ADMIN] check_failed", {path: req.path, botId: req.botId, error: error.message});
      return res.status(error.status || 503).json({ error: "Could not verify admin access for this bot. Check its TBC bridge configuration." });
    });
}

function run(action) {
  return async (req, res) => {
    try {
      console.info("[API_ROUTE] request_started", {action, path: req.path, botId: req.botId});
      const result = await tbc.call({
        botId: req.botId,
        action,
        initData: req.initData,
        payload: req.body || {}
      });
      const normalized = result && result.ok === true && result.data && typeof result.data === "object"
        ? result.data
        : result;
      console.info("[API_ROUTE] request_succeeded", {
        action, path: req.path, botId: req.botId, fields: Object.keys(normalized || {})
      });
      res.set("Cache-Control", "no-store").json(normalized);
    } catch (error) {
      console.error("[API_ROUTE] request_failed", {
        action, path: req.path, botId: req.botId, status: error.status || 503, error: error.message
      });
      res.status(error.status || 503).json({
        error: error.message || "TBC bridge request failed.",
        action,
        botId: req.botId,
        bridgeStatus: error.status || 503
      });
    }
  };
}

app.post("/api/user/summary", auth, run("user.summary"));
app.post("/api/bot/info", auth, run("bot.info"));
app.post("/api/user/redeem", auth, run("user.redeem"));
app.post("/api/user/wallet", auth, run("user.wallet"));
app.post("/api/user/withdraw", auth, run("user.withdraw"));

app.post("/api/admin/summary", auth, admin, run("admin.summary"));
app.post("/api/admin/user", auth, admin, run("admin.user"));
app.post("/api/admin/users", auth, admin, run("admin.users"));
app.post("/api/admin/transactions", auth, admin, run("admin.transactions"));
app.post("/api/admin/bot-info", auth, admin, run("bot.info"));

app.get("/health", (req, res) => {
  const botId = String(req.query.bot_id || DEFAULT_BOT_ID);
  const validBotId = /^\d{5,15}$/.test(botId);
  res.json({
    ok: true,
    multiBot: true,
    botId: validBotId ? botId : null,
    adapterConfigured: validBotId && tbc.isConfigured(botId),
    configuredBotCount: tbc.configuredBotIds().length
  });
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
if (!process.env.VERCEL) app.listen(PORT, () => console.log("Wallet Mini App listening on " + PORT));
export default app;
