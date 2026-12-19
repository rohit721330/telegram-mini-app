# Wallet Telegram Mini App — Dynamic Multi-Bot

Dark-only Telegram Mini App. One production website serves multiple TeleBot Creator bots while keeping each bot's users, balances, referrals, gifts, withdrawals and admin permissions isolated in that bot's own storage.

Production domain: https://tg-mini-app-by-rohit.vercel.app/

## Dynamic multi-bot routing

- Launch the Mini App from each bot with its own URL parameter: `https://tg-mini-app-by-rohit.vercel.app/?bot_id=TELEGRAM_BOT_ID`.
- The browser sends the selected Telegram Bot ID with each API request.
- The server resolves that Telegram Bot ID through a persistent Vercel Edge Config registry. No bot ID or webhook URL is hardcoded in `TBC_BRIDGE_URLS`.
- Each TBC bot registers its own webhook URL once by calling `POST /api/bridge/register`.
- Registration requires the shared `TBC_BRIDGE_SECRET` in the Authorization bearer header. The secret is never sent to browser code.
- The registry accepts only HTTPS TeleBot Creator webhook URLs on `api.telebotcreator.com` and stores them under server-generated keys.
- Telegram `initData` is verified by the selected bot's own TBC bridge using that bot's Telegram token. A session from one bot cannot authenticate against another bot's webhook.
- The website never stores Telegram bot tokens and does not create a second balance/referral database.

## TBC bridge registration contract

After generating the bot's webhook URL in TBC (for the command named `webapp_api`), the bot's private setup command must send:

```http
POST https://tg-mini-app-by-rohit.vercel.app/api/bridge/register
Authorization: Bearer <TBC_BRIDGE_SECRET>
Content-Type: application/json

{
  "bot_id": "<Telegram Bot ID from Bot.info().token>",
  "bridge_url": "<URL from libs.Webhook.getUrlFor('webapp_api')>"
}
```

The TBC command must make this request server-to-server. Do not place the shared secret or webhook URL in Mini App JavaScript, query parameters, or user-visible messages. A successful response contains `ok: true` and `registered: true`.

The existing bot `12317850` bridge was migrated into the registry so its current connection remains available.

## Vercel environment variables

- `TBC_BOT_ID` — legacy default used only when a client omits `bot_id`; it is not a bridge map.
- `TBC_BRIDGE_SECRET` — shared high-entropy HMAC and registration secret. Keep server-side.
- `TBC_BRIDGE_REGISTRY_ID` — Vercel Edge Config store ID.
- `TBC_BRIDGE_REGISTRY_TOKEN` — server-only Edge Config read/write token.
- `TBC_BRIDGE_URL` and `TBC_BRIDGE_URLS` are no longer used by the dynamic adapter.

## Local run

`npm install` then `npm start`.
