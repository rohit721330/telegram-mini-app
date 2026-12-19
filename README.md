# Wallet Telegram Mini App — Multi-Bot

Dark-only Telegram Mini App. One production website serves multiple TeleBot Creator bots while keeping each bot's users, balances, referrals, gifts, withdrawals and admin permissions isolated in that bot's own storage.

Production domain: https://tg-mini-app-by-rohit.vercel.app/

## Multi-bot routing

- Launch the Mini App from each bot with its own URL parameter: `https://tg-mini-app-by-rohit.vercel.app/?bot_id=TELEGRAM_BOT_ID`.
- The browser sends the selected bot ID with each API request. The server validates its format and routes only to the webhook URL mapped to that ID.
- Telegram `initData` is verified by the selected bot's own TBC bridge using that bot's Telegram token. A session from one bot cannot authenticate against another bot's webhook.
- Each bot has its own TBC webhook URL. The same bridge command can be installed in each bot; it derives its own ID from `Bot.info()`.
- The website never stores Telegram bot tokens and does not create a second balance/referral database.

## Vercel environment variables

- `TBC_BOT_ID` — legacy/default bot ID (currently `12317850`).
- `TBC_BRIDGE_URLS` — JSON object mapping bot IDs to their individual TBC webhook URLs, for example:
  ```json
  {"12317850":"https://api.telebotcreator.com/new-webhook?data=...","98765432":"https://api.telebotcreator.com/new-webhook?data=..."}
  ```
- `TBC_BRIDGE_SECRET` — one high-entropy HMAC secret shared by the server and every bot's bridge command. Keep it server-side; never put it in browser code.
- `TBC_BRIDGE_URL` — optional legacy fallback used only for `TBC_BOT_ID` while migrating to `TBC_BRIDGE_URLS`.

The bridge command in every connected bot must use the same `TBC_BRIDGE_SECRET`. Do not expose webhook URLs or the HMAC secret publicly.

## Local run

`npm install` then `npm start`.
