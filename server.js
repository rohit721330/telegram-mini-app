import express from "express";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { tbc } from "./tbc-adapter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));
const DEFAULT_BOT_ID = String(process.env.TELEGRAM_BOT_ID || "9030523817");
const PORT = Number(process.env.PORT || 3000);
const bridgeSecret = String(process.env.TBC_BRIDGE_SECRET || "");

function safeSecretMatch(candidate) {
  if (!bridgeSecret || typeof candidate !== "string") return false;
  const supplied = Buffer.from(candidate);
  const expected = Buffer.from(bridgeSecret);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function registerBridge(req, res) {
  const authorization = String(req.get("authorization") || "");
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match || !safeSecretMatch(match[1])) {
    return res.status(401).json({error: "Bridge registration authorization failed."});
  }

  const telegramBotId = String(req.body?.telegram_bot_id ?? "").trim();
  const botToken = String(req.body?.bot_token ?? "").trim();
  const bridgeUrl = String(req.body?.bridge_url ?? req.body?.bridgeUrl ?? "").trim();

  if (!/^\d{5,15}$/.test(telegramBotId) || !/^\d{5,15}:[A-Za-z0-9_-]+$/.test(botToken)) {
    return res.status(400).json({error: "A valid Telegram bot ID and bot token are required."});
  }

  fetch("https://api.telegram.org/bot" + botToken + "/getMe")
    .then(response => response.json())
    .then(telegramResult => {
      const verifiedId = String(telegramResult?.result?.id ?? "");
      if (!telegramResult?.ok || telegramResult?.result?.is_bot !== true || verifiedId !== telegramBotId) {
        return res.status(401).json({error: "Telegram bot token verification failed or the bot ID does not match."});
      }
      return tbc.registerBridge({botId: verifiedId, bridgeUrl})
        .then(result => res.set("Cache-Control", "no-store").json({ok: true, ...result}));
    })
    .catch(error => {
      if (res.headersSent) return;
      res.status(error.status || 503).json({error: error.message || "Bridge registration failed."});
    });
}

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

function unwrapBridgeResponse(value) {
  let current = value;
  for (let depth = 0; depth < 4; depth++) {
    if (!current || typeof current !== "object" || Array.isArray(current) || current.ok !== true) break;
    if (current.data && typeof current.data === "object") {
      current = current.data;
      continue;
    }
    if (current.result && typeof current.result === "object") {
      current = current.result;
      continue;
    }
    break;
  }
  return current;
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
      const normalized = unwrapBridgeResponse(result);
      if (
        normalized &&
        typeof normalized === "object" &&
        !Array.isArray(normalized) &&
        (normalized.ok === false || (typeof normalized.error === "string" && normalized.error))
      ) {
        const bridgeError = new Error(
          String(normalized.error || "TBC bridge returned an unsuccessful response.")
        );
        bridgeError.status = Number(normalized.status) || 503;
        throw bridgeError;
      }
      if (action === "bot.info") {
        const profile = normalized && typeof normalized === "object" ? normalized : {};
        const photoData = typeof profile.photo_data === "string" ? profile.photo_data : "";
        console.info("[BOT_INFO] profile_result", {
          telegramBotId: String(profile.id || ""),
          name: String(profile.name || ""),
          username: String(profile.username || ""),
          nameAvailable: Boolean(profile.name),
          usernameAvailable: Boolean(profile.username),
          photoStatus: String(profile.photo_status || (profile.photo_available ? "loaded" : "not_available")),
          photoHttpStatus: Number(profile.photo_http_status || 0),
          photoCount: Number(profile.photo_count || 0),
          photoAvailable: profile.photo_available === true || Boolean(photoData),
          photoDataLength: photoData.length
        });
      }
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

app.post("/api/bridge/register", registerBridge);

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

app.get("/health", async (req, res) => {
  const botId = String(req.query.bot_id || DEFAULT_BOT_ID);
  const validBotId = /^\d{5,15}$/.test(botId);
  try {
    const configuredBotIds = await tbc.configuredBotIds();
    res.json({
      ok: true,
      multiBot: true,
      dynamicRegistry: true,
      botId: validBotId ? botId : null,
      adapterConfigured: validBotId && configuredBotIds.includes(botId) && Boolean(bridgeSecret),
      configuredBotCount: configuredBotIds.length
    });
  } catch (error) {
    res.status(503).json({ok: false, dynamicRegistry: true, error: "Bridge registry unavailable."});
  }
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
if (!process.env.VERCEL) app.listen(PORT, () => console.log("Wallet Mini App listening on " + PORT));
export default app;
