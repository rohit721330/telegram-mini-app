const tg = window.Telegram?.WebApp;
const requestedBotId = new URLSearchParams(window.location.search).get("bot_id") || tg?.initDataUnsafe?.start_param?.match(/(?:^|&)bot_id=(\d{5,15})(?:&|$)/)?.[1] || "9030523817";
const APP_BOT_ID = /^\d{5,15}$/.test(requestedBotId) ? requestedBotId : "9030523817";
const $ = (id) => document.getElementById(id);
const state = { user: null, bot: null, data: null, tab: "home" };

function toast(message){
  const el=$("toast");
  if(!el) return;
  el.textContent=message;
  el.classList.add("show");
  setTimeout(()=>el.classList.remove("show"),2300);
}
function money(value){
  if(value===null || value===undefined || value==="") return "—";
  const n=Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}) : "—";
}
function telegramUserFallback(){
  return tg?.initDataUnsafe?.user || {};
}
async function api(path, body={}){
  console.info("[MINI_APP] api_request_started", {path, initDataPresent:Boolean(tg?.initData)});
  const response=await fetch(path,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    cache:"no-store",
    body:JSON.stringify({...body,initData:tg?.initData||"",botId:APP_BOT_ID})
  });
  const result=await response.json().catch(()=>({error:"Invalid server response"}));
  console.info("[MINI_APP] api_response_received", {path, status:response.status, ok:response.ok, fields:Object.keys(result||{}), error:result?.error||null});
  if(!response.ok) throw new Error(result.error||("Request failed ("+response.status+")"));
  let data=result;
  for(let i=0;i<3 && data && data.data && typeof data.data==="object";i++) data=data.data;
  if(data && data.ok===true && data.data && typeof data.data==="object") data=data.data;
  return data || {};
}
function setProfileImage(element, data, fallbackText){
  if(!element) return;
  const clean=typeof data==="string" ? data.trim() : "";
  if(clean && /^[A-Za-z0-9+/=]+$/.test(clean)){
    element.textContent="";
    element.style.backgroundImage='url("data:image/jpeg;base64,'+clean+'")';
    element.style.backgroundSize="cover";
    element.style.backgroundPosition="center";
    element.style.backgroundRepeat="no-repeat";
    return;
  }
  element.style.backgroundImage="";
  element.textContent=fallbackText || "U";
}
function setTab(tab){
  state.tab=tab;
  ["home","refer","gift","withdraw","bot-info"].forEach(name=>{
    const panel=$(name==="home"?"homeSummary":name+"Panel");
    if(panel) panel.classList.toggle("hidden",name!==tab);
  });
  document.querySelectorAll(".nav-item").forEach(btn=>btn.classList.toggle("active",btn.dataset.tab===tab));
  if(tab==="withdraw" && state.data) $("withdrawBalance").textContent="₹"+money(state.data.balance);
}
function normalizeBotData(source){
  const data=source && typeof source==="object" ? source : {};
  const candidates=[data.bot,data.bot_details,data.bot_info,data.botInfo,data.bot_profile];
  let details={};
  for(const candidate of candidates){
    if(candidate && typeof candidate==="object" && !Array.isArray(candidate) && Object.keys(candidate).length){
      details=candidate;
      break;
    }
  }
  return {
    ...details,
    id:details.id || details.telegram_id || data.id || data.telegram_id || data.bot_id || data.telegram_bot_id || "",
    name:details.name || details.first_name || details.bot_name || data.name || data.first_name || data.bot_name || data.bot_first_name || "",
    first_name:details.first_name || details.name || data.first_name || data.name || data.bot_first_name || "",
    username:details.username || details.bot_username || data.username || data.bot_username || "",
    photo_data:details.photo_data || details.profile_photo || details.bot_photo_data || data.photo_data || data.profile_photo || data.bot_photo_data || "",
    profile_photo:details.profile_photo || details.photo_data || data.profile_photo || data.photo_data || data.bot_photo_data || ""
  };
}
function applyBotData(bot){
  const details=normalizeBotData(bot);
  const name=details.name || details.first_name || details.bot_name || "WALLET";
  $("botName").textContent=name;
  $("botUsername").textContent=details.username ? "@"+String(details.username).replace(/^@/,"") : "SECURE MINI APP";
  setProfileImage($("botAvatar"),details.photo_data || details.profile_photo, name.slice(0,1).toUpperCase());
  renderBotInfo(details);
}
function renderBotInfo(bot){
  const details=normalizeBotData(bot);
  const name=details.name || details.first_name || "Telegram Bot";
  const username=String(details.username || "").replace(/^@/,"");
  const id=details.id || "";
  $("botInfoName").textContent=name;
  $("botInfoUsername").textContent=username ? "@"+username : "Username unavailable";
  $("botInfoId").textContent=id || "Unavailable";
  $("botInfoNameValue").textContent=name;
  $("botInfoUsernameValue").textContent=username ? "@"+username : "Unavailable";
  $("botInfoPhotoState").textContent=details.photo_data || details.profile_photo ? "Available" : "Not available";
  setProfileImage($("botInfoAvatar"),details.photo_data || details.profile_photo,name.slice(0,1).toUpperCase());
  $("openBotBtn").disabled=!username;
  $("openBotBtn").onclick=()=>{
    if(!username) return;
    const url="https://t.me/"+username;
    if(tg?.openTelegramLink) tg.openTelegramLink(url);
    else window.open(url,"_blank");
  };
  $("botInfoNotice").textContent=id ? "This profile belongs to the Telegram bot connected to this Mini App." : "Bot profile details are currently unavailable. Refresh to try again.";
}
function applyData(raw){
  const data=raw && typeof raw==="object" ? raw : {};
  const user=data.user || data.user_details || {};
  const bot=normalizeBotData(data);
  const fallback=telegramUserFallback();
  state.data=data;
  state.user=user;
  state.bot=bot;

  const userId=user.id ?? user.user_id ?? fallback.id;
  const firstName=user.first_name || fallback.first_name || user.name || "User";
  const lastName=user.last_name || fallback.last_name || "";
  const fullName=user.name || (firstName+" "+lastName).trim() || "User";
  const username=(user.username || fallback.username || "").replace(/^@/,"");

  $("welcomeName").textContent="Hi, "+firstName;
  $("telegramId").textContent="Telegram ID · "+(userId ?? "Unavailable");
  setProfileImage($("avatar"),user.photo_data,firstName.slice(0,1).toUpperCase());

  applyBotData(bot);

  $("balanceValue").textContent=money(data.balance);
  $("referralCount").textContent=data.referrals ?? 0;
  $("referralCount2").textContent=data.referrals ?? 0;
  $("walletValue").textContent=data.wallet_number || "Not linked";
  $("walletInput").value=data.wallet_number || "";
  $("withdrawState").textContent=data.withdraw_enabled===true ? "Available" : "Unavailable";
  $("accountState").textContent="Synced";
  $("refReward").textContent=data.referral_reward ?? "Configured in bot";
  $("refLink").textContent=data.referral_link || "Referral link unavailable";
  $("withdrawBalance").textContent="₹"+money(data.balance);
  $("homeNotice").textContent=data.notice || "Your data is synced from the linked Telegram bot.";
}
async function load(){
  console.info("[MINI_APP] load_started", {telegramWebAppAvailable:Boolean(tg), initDataPresent:Boolean(tg?.initData), initDataUnsafeUserPresent:Boolean(tg?.initDataUnsafe?.user)});
  if(!tg?.initData){
    $("userApp").classList.add("hidden");
    $("bottomNav").classList.add("hidden");
    $("accessError").classList.remove("hidden");
    $("accessErrorText").textContent="Open this Mini App inside Telegram to securely load your account.";
    return;
  }
  tg.ready();
  tg.expand();
  $("accountState").textContent="Connecting";
  try{
    const [summaryResult, botResult] = await Promise.allSettled([
      api("/api/user/summary"),
      api("/api/bot/info")
    ]);
    if(summaryResult.status==="rejected") throw summaryResult.reason;
    const data=summaryResult.value || {};
    console.info("[MINI_APP] summary_loaded", {hasUser:Boolean(data.user||data.user_details), hasBot:Boolean(data.bot||data.bot_details), balancePresent:data.balance!==undefined, referralsPresent:data.referrals!==undefined});
    applyData(data);
    if(botResult.status==="fulfilled"){
      const botInfo=normalizeBotData(botResult.value || {});
      state.bot=normalizeBotData({...data,...(state.bot||{}),...botInfo});
      applyBotData(state.bot);
      renderBotInfo(state.bot);
      console.info("[MINI_APP] bot_profile_loaded", {namePresent:Boolean(state.bot?.name||state.bot?.first_name), usernamePresent:Boolean(state.bot?.username), photoPresent:Boolean(state.bot?.photo_data), fields:Object.keys(botInfo)});
    } else {
      console.error("Bot profile request failed:",botResult.reason?.message);
      $("homeNotice").textContent="Account data loaded. Bot profile could not be fetched: "+(botResult.reason?.message||"Unknown error");
      $("botInfoNotice").textContent="Bot profile could not be fetched: "+(botResult.reason?.message||"Unknown error");
    }
  }catch(e){
    console.error("[MINI_APP] load_failed", {error:e.message});
    $("accountState").textContent="Connection needed";
    $("homeNotice").textContent=e.message;
    toast(e.message);
  }
}
document.querySelectorAll("[data-tab]").forEach(btn=>btn.addEventListener("click",()=>setTab(btn.dataset.tab)));
$("refreshBtn").addEventListener("click",load);
$("copyRefBtn").addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText($("refLink").textContent);toast("Referral link copied");}
  catch{toast("Copy is not available");}
});
$("redeemGiftBtn").addEventListener("click",async()=>{
  const code=$("giftCode").value.trim();
  if(!code){$("giftMessage").textContent="Enter a gift code first.";return;}
  try{const r=await api("/api/user/redeem",{code});$("giftMessage").textContent=r.message||"Gift code submitted.";await load();}
  catch(e){$("giftMessage").textContent=e.message;}
});
$("saveWalletBtn").addEventListener("click",async()=>{
  const wallet=$("walletInput").value.trim();
  if(!wallet){$("withdrawMessage").textContent="Enter a wallet first.";return;}
  try{const r=await api("/api/user/wallet",{wallet});$("withdrawMessage").textContent=r.message||"Wallet saved.";await load();}
  catch(e){$("withdrawMessage").textContent=e.message;}
});
$("withdrawBtn").addEventListener("click",()=>{
  const botUsername=state.bot?.username;
  if(!botUsername){$("withdrawMessage").textContent="Bot username unavailable. Open the connected Telegram bot and continue from its menu.";return;}
  const url="https://t.me/"+String(botUsername).replace(/^@/,"");
  if(tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url,"_blank");
  $("withdrawMessage").textContent="Continue in the Telegram bot and use the existing withdrawal flow.";
});
load();
