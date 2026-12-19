/*
 * Dynamic TBC bridge registry.
 * Telegram Bot IDs are resolved through Vercel Edge Config at runtime.
 * No per-bot IDs or webhook URLs are stored in environment variables.
 */
import crypto from "node:crypto";

const bridgeSecret = String(process.env.TBC_BRIDGE_SECRET || "");
const registryId = String(process.env.TBC_BRIDGE_REGISTRY_ID || "").trim();
const registryReadToken = String(process.env.TBC_BRIDGE_REGISTRY_TOKEN || "").trim();
const vercelApiToken = String(process.env.VERCEL_API_TOKEN || "").trim();
const vercelTeamId = String(process.env.VERCEL_TEAM_ID || "").trim();
const REGISTRY_CACHE_MS = 10000;
let registryCache = {expiresAt: 0, urls: {}};

function validBotId(value) {
  return /^\d{5,15}$/.test(String(value || ""));
}

function validateBridgeUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" &&
      url.hostname === "api.telebotcreator.com" &&
      url.pathname === "/new-webhook" &&
      Boolean(url.searchParams.get("data")) &&
      !url.username && !url.password && !url.port
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function registryReady() {
  return Boolean(registryId && vercelTeamId);
}

async function readRegistry(force = false) {
  if (!registryReady()) {
    const error = new Error("Dynamic TBC bridge registry is not configured.");
    error.status = 503;
    throw error;
  }
  if (!registryReadToken) {
    const error = new Error("Bridge registry read access is unavailable: TBC_BRIDGE_REGISTRY_TOKEN is missing.");
    error.status = 503;
    throw error;
  }

  if (!force && registryCache.expiresAt > Date.now()) return registryCache.urls;

  const response = await fetch(
    "https://global-config.vercel.com/" + encodeURIComponent(registryId) + "/items",
    {method: "GET", headers: {Authorization: "Bearer " + registryReadToken}}
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("[TBC_REGISTRY] read_failed", {status: response.status});
    const error = new Error("Could not read the dynamic TBC bridge registry.");
    error.status = 503;
    throw error;
  }

  const urls = {};
  const candidates = [
    result?.items,
    result?.result?.items,
    result?.data?.items,
    result?.result,
    result?.data,
    result
  ];

  let parsed = false;
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    parsed = true;
    const entries = Array.isArray(candidate)
      ? candidate.map(item => [item?.key, item?.value])
      : Object.entries(candidate);
    for (const [rawKey, rawValue] of entries) {
      const key = String(rawKey || "");
      const match = /^bridge_(\d{5,15})$/.exec(key);
      const value = rawValue && typeof rawValue === "object" && "value" in rawValue
        ? rawValue.value : rawValue;
      const url = validateBridgeUrl(value);
      if (match && url) urls[match[1]] = url;
    }
    if (Object.keys(urls).length) break;
  }
  console.info("[TBC_REGISTRY] read_succeeded", {
    status: response.status,
    parsed,
    configuredBotCount: Object.keys(urls).length
  });
  registryCache = {expiresAt: Date.now() + REGISTRY_CACHE_MS, urls};
  return urls;
}

async function getBridgeUrl(botId) {
  const id = String(botId || "");
  if (!validBotId(id)) return "";
  const urls = await readRegistry();
  return urls[id] || "";
}

async function registerBridge({botId, bridgeUrl}) {
  const id = String(botId || "").trim();
  const url = validateBridgeUrl(bridgeUrl);
  if (!validBotId(id)) {
    const error = new Error("A valid Telegram bot ID is required.");
    error.status = 400;
    throw error;
  }
  if (!url) {
    const error = new Error("A valid TeleBot Creator webhook URL is required.");
    error.status = 400;
    throw error;
  }
  if (!registryReady()) {
    const error = new Error("Dynamic TBC bridge registry is not configured.");
    error.status = 503;
    throw error;
  }

  // A previously provisioned identical URL needs no write credential.
  // This keeps repeated /start registration idempotent while still requiring
  // a Vercel API token whenever the registry value must actually change.
  const currentRegistry = await readRegistry(true);
  if (currentRegistry[id] === url) {
    registryCache = {expiresAt: Date.now() + REGISTRY_CACHE_MS, urls: currentRegistry};
    console.info("[TBC_REGISTRY] bridge_already_registered", {botId: id});
    return {botId: id, registered: true, alreadyRegistered: true};
  }

  if (!vercelApiToken) {
    const error = new Error("Bridge registration is not enabled yet: VERCEL_API_TOKEN is missing or lacks Global Config write access.");
    error.status = 503;
    throw error;
  }
  const response = await fetch(
    "https://api.vercel.com/v1/global-config/" + encodeURIComponent(registryId) + "/items?teamId=" + encodeURIComponent(String(process.env.VERCEL_TEAM_ID || "")),
    {
      method: "PATCH",
      headers: {
        Authorization: "Bearer " + vercelApiToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        items: [{operation: "upsert", key: "bridge_" + id, value: url}]
      })
    }
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("[TBC_REGISTRY] write_failed", {botId: id, status: response.status});
    const error = new Error("Could not register this bot's TBC bridge URL.");
    error.status = 503;
    throw error;
  }

  registryCache.urls[id] = url;
  registryCache.expiresAt = Date.now() + REGISTRY_CACHE_MS;
  console.info("[TBC_REGISTRY] bridge_registered", {botId: id});
  return {botId: id, registered: true};
}

async function call({botId, action, initData, payload}) {
  const id = String(botId || "");
  if (!validBotId(id)) {
    const error = new Error("A valid Telegram bot ID is required.");
    error.status = 400;
    throw error;
  }

  const bridgeUrl = await getBridgeUrl(id);
  console.info("[TBC_BRIDGE] request_started", {
    action, botId: id, bridgeUrlConfigured: Boolean(bridgeUrl),
    secretConfigured: Boolean(bridgeSecret), initDataPresent: Boolean(initData)
  });

  if (!bridgeUrl || !bridgeSecret) {
    console.error("[TBC_BRIDGE] configuration_missing", {
      action, botId: id, bridgeUrlConfigured: Boolean(bridgeUrl),
      secretConfigured: Boolean(bridgeSecret)
    });
    const error = new Error(!bridgeUrl
      ? "No TBC bridge URL is registered for Telegram bot #" + id + ". Start the bot once to complete automatic bridge registration."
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
  const returnedData = result?.data ?? result;
  console.info("[TBC_BRIDGE] payload_received", {
    action,
    botId: id,
    httpOk: response.ok,
    envelopeOk: result?.ok,
    hasData: Boolean(result?.data),
    returnedFields: returnedData && typeof returnedData === "object" ? Object.keys(returnedData) : [],
    returnedOk: returnedData?.ok,
    returnedStatus: returnedData?.status,
    error: returnedData?.error || result?.error || null
  });
  if (!response.ok || result?.ok === false || returnedData?.ok === false || returnedData?.error) {
    const error = new Error(returnedData?.error || result?.error || "TBC bridge request failed");
    error.status = returnedData?.status || result?.status || response.status || 503;
    throw error;
  }
  return returnedData;
}

async function isAdmin(botId, initData) {
  const result = await call({botId, action: "auth.is_admin", initData, payload: {}});
  return result.is_admin === true;
}

export const tbc = {
  call,
  isAdmin,
  registerBridge,
  isConfigured: async botId => Boolean(await getBridgeUrl(botId) && bridgeSecret),
  configuredBotIds: async () => Object.keys(await readRegistry())
};
