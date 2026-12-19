const tg = window.Telegram?.WebApp;
const requestedBotId = new URLSearchParams(window.location.search).get("bot_id") || "12317850";
const APP_BOT_ID = /^\\d{5,15}$/.test(requestedBotId) ? requestedBotId : "12317850";
const $ = id => document.getElementById(id);
const state = { initData: "", botId: APP_BOT_ID, summary: null, users: [], userOffset: 0, userQuery: "", userLimit: 25, transactions: [], transactionOffset: 0, transactionLimit: 25 };

const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const safe = value => value === null || value === undefined || value === "" ? "—" : String(value);
const dateText = value => safe(value);
function toast(message) { const el = $("toast"); el.textContent = message; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 2400); }
function setText(id, value) { const el = $(id); if (el) el.textContent = safe(value); }
function node(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = safe(text); return el; }
function cell(row, value, className) { const td = node("td", className, value); row.appendChild(td); return td; }
function badge(value, good) { return node("span", "state-badge " + (good ? "good" : "neutral"), value); }
async function api(path, body = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ ...body, initData: state.initData, botId: state.botId })
  });
  const data = await response.json().catch(() => ({ error: "Invalid server response." }));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function showView(view) {
  document.querySelectorAll(".admin-view").forEach(el => el.classList.toggle("hidden", el.id !== view + "View"));
  document.querySelectorAll(".side-link").forEach(el => el.classList.toggle("active", el.dataset.view === view));
  const titles = { dashboard: ["Dashboard", "Live overview from your Telegram bot storage."], users: ["Users", "Search user records, verification states and transaction histories."], transactions: ["Transactions", "Recent financial activity recorded by the bot."], withdrawals: ["Withdrawals", "Payout records and statuses."], gifts: ["Gift Codes", "Gift code activity and claim limits."], channels: ["Channels", "Required-channel and payout-channel configuration."], settings: ["Bot Settings", "Read-only configuration snapshot from the bot."] };
  setText("adminHeading", titles[view][0]); setText("pageSubtitle", titles[view][1]);
  if (view === "users" && !state.users.length) loadUsers();
  if (view === "transactions" && !state.transactions.length) loadTransactions();
}
function renderKeyValues(target, entries) {
  const el = $(target); el.replaceChildren();
  entries.forEach(([label, value]) => {
    const row = node("div", "data-row"); row.append(node("span", "data-label", label)); row.append(node("strong", "data-value", value)); el.append(row);
  });
}
function renderRecordList(target, items, fields, empty) {
  const el = $(target); el.replaceChildren();
  if (!Array.isArray(items) || !items.length) { el.append(node("div", "empty-state", empty)); return; }
  items.forEach(item => {
    const row = node("div", "record-item");
    const left = node("div", "record-main");
    left.append(node("strong", "", fields.title(item)));
    left.append(node("small", "", fields.subtitle(item)));
    row.append(left);
    row.append(node("strong", "record-amount", fields.amount(item)));
    el.append(row);
  });
}
function renderDashboard() {
  const d = state.summary || {};
  setText("adminUsers", Number(d.total_users || 0).toLocaleString("en-IN"));
  setText("adminWithdrawals", Number(d.total_withdraw_count || 0).toLocaleString("en-IN"));
  setText("adminFund", money(d.remaining_fund));
  setText("adminWithdrawMode", d.withdraw_enabled ? "Active" : "Disabled");
  setText("adminUser", d.user?.first_name || "Admin");
  setText("sidebarStatus", "Data synced");
  $("connectionBanner").classList.add("connected");
  setText("connectionText", "Secure connection active · Live data loaded from bot #" + state.botId);
  const settings = d.settings || {};
  renderKeyValues("overviewList", [
    ["Bot status", settings.bot_status], ["Withdraw status", settings.withdraw_status],
    ["Total fund", money(d.total_fund)], ["Used fund", money(d.used_fund)], ["Withdrawn amount", money(d.total_withdraw_amount)],
    ["Banned users", d.banned_users_count], ["Gift transactions", d.gift_transaction_count],
    ["Minimum withdrawal", money(settings.min_withdraw)], ["Withdrawal limits", safe(settings.withdraw_limit_min) + " – " + safe(settings.withdraw_limit_max)],
    ["Minimum referrals", settings.min_refers], ["Referral reward", "₹" + safe(settings.min_refer) + " – ₹" + safe(settings.max_refer)],
    ["Withdrawal tax", settings.withdraw_tax_enabled ? safe(settings.withdraw_tax_percent) + "%" : "Disabled"],
    ["Available gateways", (settings.active_gateways || []).join(", ") || "None"]
  ]);
  renderRecordList("dashboardWithdrawals", d.recent_withdrawals, {
    title: x => "User " + safe(x.user_id), subtitle: x => safe(x.gateway) + " · " + safe(x.time), amount: x => money(x.amount)
  }, "No withdrawal records found.");
  renderRecordList("dashboardGifts", d.gift_codes, {
    title: x => "Code " + safe(x.code), subtitle: x => safe(x.claimed) + " claims · " + (x.is_active ? "Active" : "Inactive"), amount: x => money(x.amount)
  }, "No gift codes found.");
  renderKeyValues("botInfoList", [["TBC Bot ID", state.botId], ["Registered users", d.total_users], ["Total withdrawals", d.total_withdraw_count], ["Remaining fund", money(d.remaining_fund)]]);
  loadBotInfo();
}
async function loadBotInfo() {
  try {
    const d = await api("/api/admin/bot-info");
    setText("botName", d.name || "Wallet Bot");
    setText("botUsername", d.username ? "@" + d.username : "Username unavailable");
    setText("botTelegramId", "Telegram ID " + safe(d.id));
    if (d.photo_data) {
      $("botAvatar").src = "data:image/jpeg;base64," + d.photo_data;
      $("botAvatar").classList.remove("hidden"); $("botAvatarFallback").classList.add("hidden");
    }
  } catch (e) { setText("botUsername", "Bot profile unavailable"); }
}
function renderTableEmpty(id, cols, message) {
  const body = $(id); body.replaceChildren(); const tr = node("tr"); const td = node("td", "empty-state", message); td.colSpan = cols; tr.append(td); body.append(tr);
}
async function loadUsers() {
  const body = $("usersTable"); renderTableEmpty("usersTable", 7, "Loading user records…");
  try {
    const d = await api("/api/admin/users", { query: state.userQuery, offset: state.userOffset, limit: state.userLimit });
    state.users = d.users || [];
    setText("userCount", Number(d.total || 0).toLocaleString("en-IN") + " users");
    setText("usersPageInfo", state.users.length ? (d.offset + 1) + "–" + (d.offset + state.users.length) + " of " + d.total : "No matching users");
    $("usersPrev").disabled = d.offset <= 0;
    $("usersNext").disabled = !d.has_more;
    body.replaceChildren();
    if (!state.users.length) return renderTableEmpty("usersTable", 7, "No users matched this search.");
    state.users.forEach(user => {
      const tr = node("tr");
      const identity = node("td"); const identityMain = node("strong", "table-primary", user.name); const identitySub = node("small", "table-secondary", user.username ? "@" + user.username : "Telegram user"); identity.append(identityMain, identitySub); tr.append(identity);
      cell(tr, user.user_id); cell(tr, money(user.balance)); cell(tr, user.referrals);
      const verify = node("td"); const marks = node("div", "verification-pills");
      [["C", user.contact_verified], ["D", user.device_verified], ["Ch", user.channel_verified]].forEach(([label, ok]) => marks.append(badge(label, ok)));
      verify.append(marks); tr.append(verify);
      const status = node("td"); status.append(badge(user.banned ? "Banned" : "Active", !user.banned)); tr.append(status);
      const action = node("td"); const btn = node("button", "text-button", "View"); btn.type = "button"; btn.addEventListener("click", () => loadUserDetail(user.user_id)); action.append(btn); tr.append(action);
      body.append(tr);
    });
  } catch (e) { renderTableEmpty("usersTable", 7, e.message); toast(e.message); }
}
function renderDetail(d) {
  $("userDetailCard").classList.remove("hidden");
  setText("detailUserName", d.name || "User"); setText("detailUserId", "Telegram ID · " + d.user_id + (d.username ? " · @" + d.username : ""));
  renderKeyValues("userDetailGrid", [
    ["Balance", money(d.balance)], ["Wallet number", d.wallet_number], ["Referrals", d.referrals],
    ["Invited by", d.invited_by], ["Referral reward credited", d.ref_bonus_given ? "Yes" : "No"],
    ["Account status", d.banned ? "Banned" : "Active"], ["Total transactions", d.transaction_count]
  ]);
  const v = d.verification || {};
  renderKeyValues("userVerification", [
    ["Contact verification", v.contact_verification === "true" ? "Verified" : "Not verified"],
    ["Device verification", v.device_verification ? "Verified" : "Not verified"],
    ["Channel verification", v.channel_verified ? "Verified" : "Not verified"],
    ["All verifications passed", v.all_verifications_passed ? "Yes" : "No"],
    ["Joined all channels", v.joined_all_channels ? "Yes" : "No"],
    ["Admin approved", v.approved ? "Yes" : "No"]
  ]);
  renderRecordList("userReferrals", d.referral_list, {
    title: x => x.name + " · " + x.user_id, subtitle: x => (x.username ? "@" + x.username + " · " : "") + (x.verified_referral ? "Reward qualified" : "Not qualified"), amount: x => money(x.balance)
  }, "No referral records found.");
  renderRecordList("userTransactions", (d.transaction_history || []).slice().reverse(), {
    title: x => safe(x.type || x.transaction_type || "Transaction") + " · " + safe(x.txid || x.tx_id),
    subtitle: x => safe(x.gateway || x.code || x.time) + " · " + safe(x.status), amount: x => money(x.amount)
  }, "No transaction history found.");
  $("userRawRecord").textContent = JSON.stringify(d.user_record || {}, null, 2);
  $("userDetailCard").scrollIntoView({ behavior: "smooth", block: "start" });
}
async function loadUserDetail(userId) {
  try { const d = await api("/api/admin/user", { userId }); renderDetail(d); }
  catch (e) { toast(e.message); }
}
async function loadTransactions() {
  renderTableEmpty("transactionsTable", 7, "Loading transaction records…");
  try {
    const d = await api("/api/admin/transactions", { offset: state.transactionOffset, limit: state.transactionLimit });
    state.transactions = d.transactions || [];
    setText("transactionCount", d.total + " records");
    setText("transactionsPageInfo", state.transactions.length ? (d.offset + 1) + "–" + (d.offset + state.transactions.length) + " of " + d.total : "No records");
    $("transactionsPrev").disabled = d.offset <= 0; $("transactionsNext").disabled = !d.has_more;
    const body = $("transactionsTable"); body.replaceChildren();
    if (!state.transactions.length) return renderTableEmpty("transactionsTable", 7, "No transaction records found.");
    state.transactions.forEach(x => {
      const tr = node("tr"); cell(tr, x.record_type === "withdrawal" ? "Withdrawal" : "Gift redemption");
      cell(tr, x.user_id); cell(tr, x.txn_id || x.tx_id); cell(tr, money(x.amount));
      cell(tr, x.gateway || x.code || "—");
      const st = cell(tr, ""); st.append(badge(x.status || "Unknown", String(x.status || "").toLowerCase() === "success"));
      cell(tr, x.time); body.append(tr);
    });
  } catch (e) { renderTableEmpty("transactionsTable", 7, e.message); toast(e.message); }
}
function renderOtherSections() {
  const d = state.summary || {};
  const withdrawals = d.recent_withdrawals || [];
  const wbody = $("withdrawalsTable"); wbody.replaceChildren();
  if (!withdrawals.length) renderTableEmpty("withdrawalsTable", 7, "No withdrawals found.");
  withdrawals.slice().reverse().forEach(x => {
    const tr = node("tr"); cell(tr, x.user_id); cell(tr, money(x.amount)); cell(tr, money(x.original_amount));
    cell(tr, money(x.tax_amount)); cell(tr, x.gateway); const st = cell(tr, ""); st.append(badge(x.status || "Unknown", String(x.status || "").toLowerCase() === "success")); cell(tr, x.time); wbody.append(tr);
  });
  const gifts = d.gift_codes || []; setText("giftCount", gifts.length + " codes");
  const gbody = $("giftsTable"); gbody.replaceChildren();
  if (!gifts.length) renderTableEmpty("giftsTable", 5, "No gift codes configured.");
  gifts.forEach(x => { const tr = node("tr"); cell(tr, x.code); cell(tr, money(x.amount)); cell(tr, x.claimed); cell(tr, x.max_users || "Unlimited"); const st = cell(tr, ""); st.append(badge(x.is_active ? "Active" : "Inactive", !!x.is_active)); gbody.append(tr); });
  const channels = d.channels || []; setText("channelCount", channels.length + " channels");
  renderRecordList("channelsList", channels, { title: x => x.name, subtitle: x => x.username ? "@" + x.username + " · " + x.id : x.id, amount: x => x.status }, "No required channels configured.");
  const p = d.payout_channel || {};
  renderKeyValues("payoutChannel", [["Channel", p.payout_name], ["Channel ID", p.payout_id], ["Username", p.payout_username ? "@" + p.payout_username : ""], ["Status", p.status], ["Invite link", p.payout_invite_link]]);
  const settings = d.settings || {};
  const settingsEntries = Object.entries(settings).filter(([key]) => !/token|secret|api.?key|password|credential/i.test(key));
  renderKeyValues("settingsGrid", settingsEntries.map(([key, value]) => [key.replaceAll("_", " "), Array.isArray(value) ? value.join(", ") : typeof value === "object" && value !== null ? JSON.stringify(value) : safe(value)]));
  $("settingsRaw").textContent = JSON.stringify(settings, null, 2);
}
async function refreshAll() {
  setText("connectionText", "Refreshing bot data…");
  try {
    state.summary = await api("/api/admin/summary");
    renderDashboard(); renderOtherSections();
    if (!$("usersView").classList.contains("hidden")) await loadUsers();
    if (!$("transactionsView").classList.contains("hidden")) await loadTransactions();
    toast("Bot data refreshed.");
  } catch (e) {
    $("connectionBanner").classList.remove("connected");
    setText("connectionText", e.message); setText("sidebarStatus", "Connection error"); toast(e.message);
  }
}
document.querySelectorAll(".side-link").forEach(btn => btn.addEventListener("click", () => showView(btn.dataset.view)));
document.querySelectorAll("[data-open]").forEach(btn => btn.addEventListener("click", () => showView(btn.dataset.open)));
$("refreshAdmin").addEventListener("click", refreshAll);
$("searchUserBtn").addEventListener("click", () => { state.userQuery = $("userSearch").value.trim(); state.userOffset = 0; loadUsers(); });
$("userSearch").addEventListener("keydown", e => { if (e.key === "Enter") $("searchUserBtn").click(); });
$("usersPrev").addEventListener("click", () => { state.userOffset = Math.max(0, state.userOffset - state.userLimit); loadUsers(); });
$("usersNext").addEventListener("click", () => { state.userOffset += state.userLimit; loadUsers(); });
$("transactionsPrev").addEventListener("click", () => { state.transactionOffset = Math.max(0, state.transactionOffset - state.transactionLimit); loadTransactions(); });
$("transactionsNext").addEventListener("click", () => { state.transactionOffset += state.transactionLimit; loadTransactions(); });
$("closeUserDetail").addEventListener("click", () => $("userDetailCard").classList.add("hidden"));

async function init() {
  if (!tg?.initData) {
    document.querySelector(".admin-main").replaceChildren();
    const card = node("section", "admin-card access-card");
    card.append(node("h2", "", "Telegram admin session required"));
    card.append(node("p", "muted", "Open this page from the Telegram bot using an authorized admin account."));
    document.querySelector(".admin-main").append(card);
    return;
  }
  state.initData = tg.initData;
  const brandLink = document.querySelector(".sidebar-brand");
  if (brandLink) brandLink.href = "/admin?bot_id=" + encodeURIComponent(state.botId);
  setText("linkedBotId", "#" + state.botId);
  setText("botIdPill", "TBC #" + state.botId);
  tg.ready(); tg.expand();
  await refreshAll();
}
init();
