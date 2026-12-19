/*
 * Multi-bot TBC bridge adapter.
 * Each bot has its own TBC webhook URL; all configured bots share the
 * server-side HMAC secret. Bot IDs and URLs are never exposed to browser code.
 */
import crypto from "node:crypto";

const legacyBotId = String(process.env.TBC_BOT_ID || "12317850");
const legacyBridgeUrl = String(process.env.TBC_BRIDGE_URL || "").trim();
const bridgeSecret = String(process.env.TBC_BRIDGE_SECRET || "");

function readBridgeUrls() {
  const raw = String(process.env.TBC_BRIDGE_URLS || "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result = {};
    for (const [id, url] of Object.entries(parsed)) {
      if (/^\d{5,15}$/.test(String(id)) && typeof url === "string" && /^https:\/\//i.test(url.trim())) {
        result[String(id)] = url.trim();
      }
    }
    return result;
  } catch (error) {
    console.error("[TBC_BRIDGE] invalid_TBC_BRIDGE_URLS_json");
    return {};
  }
}

function bridgeUrlFor(botId) {
  const id = String(botId || "");
  const urls = readBridgeUrls();
  if (urls[id]) return urls[id];
  if (id === legacyBotId) return legacyBridgeUrl;
  return "";
}

async function call({botId, action, initData, payload}) {
  const id = String(botId || "");
  const bridgeUrl = bridgeUrlFor(id);
  console.info("[TBC_BRIDGE] request_started", {
    action, botId: id, bridgeUrlConfigured: Boolean(bridgeUrl),
    secretConfigured: Boolean(bridgeSecret), initDataPresent: Boolean(initData)
  });
  if (!/^\d{5,15}$/.test(id)) {
    const error = new Error("A valid Telegram bot ID is required.");
    error.status = 400;
    throw error;
  }
  if (!bridgeUrl || !bridgeSecret) {
    console.error("[TBC_BRIDGE] configuration_missing", {
      action, botId: id, bridgeUrlConfigured: Boolean(bridgeUrl),
      secretConfigured: Boolean(bridgeSecret)
    });
    const error = new Error(!bridgeUrl
      ? "No TBC bridge URL is configured for bot #" + id + "."
      : "The TBC bridge signing secret is not configured.");
    error.status = 503;
    throw error;
  }

  const body = JSON.stringify({bot_id: id, action, initData, payload});
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac("sha256", bridgeSecret)
    .update(timestamp + "." + body).digest("hex");
  const response = await fetch(bridgeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Wallet-Timestamp": timestamp,
      "X-Wallet-Signature": signature
    },
    body
  });
  console.info("[TBC_BRIDGE] http_response", {action, botId: id, status: response.status, ok: response.ok});
  const result = await response.json().catch(() => ({error: "Invalid TBC bridge response"}));
  console.info("[TBC_BRIDGE] payload_received", {
    action, botId: id, resultOk: result?.ok, hasData: Boolean(result?.data),
    error: result?.error || null
  });
  if (!response.ok || result.ok === false) {
    const error = new Error(result.error || "TBC bridge request failed");
    error.status = result.status || response.status || 503;
    throw error;
  }
  return result.data ?? result;
}

async function isAdmin(botId, initData) {
  const result = await call({botId, action: "auth.is_admin", initData, payload: {}});
  return result.is_admin === true;
}

export const tbc = {
  call,
  isAdmin,
  isConfigured(botId) {
    return Boolean(bridgeSecret && bridgeUrlFor(String(botId || legacyBotId)));
  },
  configuredBotIds() {
    const ids = Object.keys(readBridgeUrls());
    if (legacyBridgeUrl && !ids.includes(legacyBotId)) ids.push(legacyBotId);
    return ids;
  }
};
