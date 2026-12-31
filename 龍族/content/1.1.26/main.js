"use strict";
const { app, BrowserWindow, Menu, Tray, nativeImage, ipcMain, globalShortcut, powerMonitor, dialog } = require("electron");
// 關掉 Windows 的「視窗被遮住就停畫」判斷：它會卡在「被遮住」，桌寵就整隻不見（使用者 2026-11-29）
app.commandLine?.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
const fs = require("fs");
const path = require("path");
const accounts = require("./accounts");
const createCompanion = require("./companion");
const vpn = require("./vpn");
const sellRules = require("./sell-rules");
// 匿名啟動計數：每次主程式啟動只回報一次，不含帳號、角色或存檔。
let startupCounted = false;
function countStartup() {
  if (startupCounted || process.env.NODE_ENV === "test" || process.argv.includes("--selftest")) return;
  startupCounted = true;
  try {
    const url = new URL("https://taiwangame2.goatcounter.com/count");
    url.searchParams.set("p", "/程式/龍族桌寵/啟動");
    url.searchParams.set("t", "程式：龍族桌寵啟動");
    url.searchParams.set("e", "true");
    url.searchParams.set("rnd", Math.random().toString(36).slice(2));
    // GoatCounter 會把沒有瀏覽器 User-Agent 的請求當機器人丟掉（1.0.77 以前一次都沒記到）；照 D2 電腦版的寫法帶上。
    const headers = { "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome || "130.0"} Safari/537.36 RajaPet/${app.getVersion()}`, "Accept-Language": "zh-TW,zh;q=0.9" };
    const request = require("https").get(url, { timeout: 10000, headers }, response => response.resume());
    request.on("timeout", () => request.destroy());
    request.on("error", () => {}); // 離線或計數服務失敗不影響啟動。
    request.on("socket", socket => socket.unref());
  } catch (_) {}
}

const PET_WARNING_AFTER = 5; // 無硬上限；第六隻起由使用者確認連線與效能風險。
const pets = new Map();
let tray, accountsWin, selected = null, quitting = false;
let lastInfo;
let snapTimer, petCheckTimer, guildAcceptTimer, guideTimer, guardTimer, guiding = 0;
const guildAuto=require("./guild-auto")({pets,isQuitting:()=>quitting});
const rosterFile = () => path.join(app.getPath("userData"), "active-pets.json");
const owner = e => [...pets.values()].find(p => p.owns(e.sender));
const activePet = () => pets.get(selected) || pets.values().next().value;
function saveRoster() { fs.writeFileSync(rosterFile(), JSON.stringify([...pets.keys()])); }
function accountsInfo() {
  return { accounts: accounts.all(), pets: [...pets.values()].map(p => p.info()), maxPets: null, warningAfter: PET_WARNING_AFTER };
}
function changed() {
  if (quitting) return;
  // 有桌寵才巡查（桌寵不見了會自己叫回來，見 checkPets）
  if (pets.size && !petCheckTimer) petCheckTimer = setInterval(checkPets, PET_CHECK_MS);
  else if (!pets.size && petCheckTimer) { clearInterval(petCheckTimer); petCheckTimer = undefined; }
  // 組隊全滅、維護預告（見 teamWipeTick／maintTick）
  if(pets.size&&!guardTimer)guardTimer=setInterval(()=>{try{teamWipeTick();}catch{}try{maintTick();}catch{}try{treasureFollowTick();}catch{}try{treasureChainTick();}catch{}try{treasureStatsTick();}catch{}try{treasureAskTick();}catch{}try{treasureAfterTick();}catch{}try{treasureLeadFixTick();}catch{}try{teamHoldTick();}catch{}try{teamLeaderSyncTick();}catch{}},2000);
  else if(!pets.size&&guardTimer){clearInterval(guardTimer);guardTimer=undefined;}
  if(pets.size&&!guildAcceptTimer)guildAcceptTimer=setInterval(()=>guildAuto.tick().catch(()=>{}),5000);
  else if(!pets.size&&guildAcceptTimer){clearInterval(guildAcceptTimer);guildAcceptTimer=undefined;}
  // 找隊友：兩隻以上才要互相轉座標
  if(pets.size>1&&!guideTimer)guideTimer=setInterval(()=>guideRelay().catch(()=>{}),2000);
  else if(pets.size<2&&guideTimer){clearInterval(guideTimer);guideTimer=undefined;}
  const info = accountsInfo();
  const key = JSON.stringify(info);
  if (key !== lastInfo) accountsWin?.webContents.send("accounts:changed", info);
  lastInfo = key;
  tray?.setToolTip(`龍族桌寵（${pets.size} 隻）`);
}
/** 每 2 秒把同一間房的桌寵座標互相轉一次（死亡、回補後離太遠時，桌寵靠這個帶角色走回隊友旁邊）。 */
async function guideRelay() {
  if (quitting || Date.now() - guiding < 10000) return; // 上一輪還沒回來（網頁重新載入時可能永遠不回）：最多等 10 秒
  guiding = Date.now();
  try {
    const list = [...pets.values()].filter((p) => p.info().status === "ingame");
    if (list.length < 2) return;
    const at = await Promise.all(list.map((p) => p.guidePos().catch(() => null)));
    await Promise.all(list.map((p, i) => {
      if (!at[i]) return null;
      const mates = at.filter((m, k) => k !== i && m && m.room === at[i].room);
      return mates.length ? p.guideSet(mates).catch(() => {}) : null;
    }));
  } finally { guiding = 0; }
}
function closePet(id) {
  const pet = pets.get(id);
  if (!pet) return;
  if (currentTrade && (currentTrade.fromId === id || currentTrade.toId === id)) endTrade("error", "有一隻桌寵關掉了");
  for(const group of [1,2]){
    const slot=teamSlot(group),active=slot.current||slot.pending||slot.saved;
    if(active?.leaderId===id)stopTeam(group);
    else if(active?.memberIds.includes(id)){
      for(const field of ["current","pending","saved","draft"])if(slot[field]?.memberIds)slot[field]={...slot[field],memberIds:slot[field].memberIds.filter(m=>m!==id)};
      if(slot.current)pets.get(slot.current.leaderId)?.setTeamMembers(slot.current.memberIds.map(m=>pets.get(m)?.teamInfo().name).filter(Boolean));
      saveTeam(group);
    }
  }
  pets.delete(id); pet.dispose();
  ensureVisiblePet();
  if(!pets.size&&trainingWin&&!trainingWin.isDestroyed())trainingWin.destroy();
  saveRoster(); changed();
  if (!pets.size && !quitting) openAccounts();
}
function openPet(id, restoring = false) {
  if (id !== null && !accounts.find(id)) throw new Error("找不到這個帳號");
  const existing = pets.get(id);
  if (existing) { selected = id; existing.show(); return existing; }
  if (!restoring && pets.size >= PET_WARNING_AFTER) {
    const options = {
      type: 'warning', title: '多開桌寵提醒',
      message: `即將開啟第 ${pets.size + 1} 隻桌寵`,
      detail: '同時開啟超過五隻桌寵，可能造成連線不穩、斷線或電腦效能不足。每隻桌寵都會持續使用記憶體、CPU 與網路資源（隱藏時也會在背景運行）。請依自己的電腦與網路狀況決定是否繼續。',
      buttons: ['取消', '繼續開啟'], defaultId: 0, cancelId: 0, noLink: true,
    };
    const answer = accountsWin && !accountsWin.isDestroyed() ? dialog.showMessageBoxSync(accountsWin, options) : dialog.showMessageBoxSync(options);
    if (answer !== 1) throw new Error('已取消開啟桌寵');
  }
  if (!restoring && id !== null && pets.size === 1 && pets.has(null) && !pets.get(null).info().character) {
    pets.get(null).dispose(); pets.delete(null);
  }
  const usedSlots = new Set([...pets.values()].map(p => p.slot));
  let slot = 0;
  while (usedSlots.has(slot)) slot++;
  const pet = createCompanion({ accountId: id, slot, onChange: changed, onClose: () => closePet(id), managerMenu: () => managerMenu(id), openTraining, onTeamLog: sendTeamStatus, openTeam: (preset) => openTeam({ ...preset, petId: id }) });
  pet.slot = slot; pets.set(id, pet); selected = id;
  pet.start(); pet.setSellGlobal(sellGlobal()); saveRoster(); changed();
  return pet;
}
// 外殼（boot.js）給的自動更新；直接用 electron main.js 跑的舊方式沒有外殼，就沒有更新
const shell = global.petShell;
/** 全部桌寵共用的選單項目，各隻桌寵的右鍵選單照分類拿去放（companion.js buildMenu）。 */
const shownPets = () => [...pets.values()].filter(p => !p.hidden());
function ensureVisiblePet() {
  if(quitting||!pets.size||shownPets().length)return;
  const first=pets.values().next().value;
  if(first.show())selected=first.accountId;
}
function hidePet(id) {
  const p=pets.get(id);
  if(!p||p.hidden())return false;
  // 每次執行都重算，不只靠選單 disabled，舊選單也不能隱藏最後一隻。
  if(shownPets().length<=1)return false;
  p.hide();
  if(selected===id)selected=shownPets()[0]?.accountId??null;
  return true;
}
function showAllPets(){for(const p of pets.values())p.show();}
let allOfflineRunning = false;
async function offlineAllPets() {
  if (allOfflineRunning || quitting) return;
  const list = [...pets.values()];
  if (!list.length) return;
  allOfflineRunning = true;
  try {
    // 各帳號獨立確認；其中一隻失敗不阻止其他隻完成離線。
    const results = await Promise.allSettled(list.map(p => p.closeAfterOfflineLife()));
    const success = results.filter(r => r.status === "fulfilled" && r.value?.ok).length;
    const text = "全部桌寵離線生產：成功 " + success + " 隻、未完成 " + (list.length - success) + " 隻";
    for (const p of pets.values()) { p.log(text); p.say(text + "，請查看各隻桌寵訊息"); }
    return { success, failed: list.length - success };
  } finally { allOfflineRunning = false; changed(); }
}
function managerMenu(forPetId) {
  return {
    offlineAll: { label: "全部桌寵回到城內掛生產離線", enabled: !!pets.size && !allOfflineRunning, click: offlineAllPets },
    recall: { label: "桌寵不見了？全部叫回來", enabled: !!pets.size, click: recallPets },
    update: shell ? shell.updates.menuItem() : null,
    team: { label: "練功整合設定…", enabled: !!pets.size, click: () => openTraining("team", forPetId === undefined ? selected : forPetId) },
    guild: { label: "公會管理與邀請…", enabled: !!pets.size, click: () => openTraining("guild", forPetId === undefined ? selected : forPetId) },
    inv: { label: currentTrade ? "物品欄與交易（交易中）…" : "物品欄與交易…", click: openInv },
    // 開關、登入、隱藏／顯示桌寵都在這個視窗（使用者 2026-11-30：原本的「其他桌寵」子選單、「桌寵顯示／隱藏」拿掉）
    manage: { label: `桌寵管理（${pets.size} 隻）…`, click: openAccounts },
    memory: { label: `釋放記憶體（上限 ${(memLimitMb() / 1024).toFixed(1)} GB）…`, click: openMemory },
  };
}

// ── 桌寵不見了：自動巡查＋手動叫回 ──────────────────────────
// 使用者 2026-11-29：別的程式接管電腦操作之後，三隻桌寵都從桌面消失、背景照跑。當時視窗都在原位、也在最上層，
// 但 Chromium 以為被遮住（visibilityState＝hidden）停畫；叫醒後顯示卡程式那層還是壞的（一次只畫得出兩隻，
// 重建／改大小一隻就換另一隻不見），只有顯示卡程式重開＋重建視窗才全部回來（實測，遊戲不會斷線）。
const PET_CHECK_MS = 15000;
const PET_MIN_FRAMES = 40; // 15 秒畫不到這麼多格（正常上千格）＝停畫了
const GPU_RESTART_GAP_MS = 60 * 60 * 1000; // 自動重開顯示卡程式最多一小時一次（短時間太多次 Chromium 會整個改用軟體畫）
const PET_REBUILD_GAP_MS = 5 * 60 * 1000;
// 顯示卡程式記憶體上限：玩家在「桌寵管理」用拉條自己決定（使用者 2026-12-08），
// 範圍 1 GB～這台電腦實體記憶體的 80%，每格 0.5 GB；沒設過用 3 GB（正常約 250～400 MB）
const MEM_STEP_MB = 512, MEM_MIN_MB = 1024, MEM_DEFAULT_MB = 3 * 1024;
const memFile = () => path.join(app.getPath("userData"), "memory-guard.json");
const memMaxMb = () => Math.max(MEM_MIN_MB, Math.floor(require("os").totalmem() / 1048576 * 0.8 / MEM_STEP_MB) * MEM_STEP_MB);
const memClamp = (mb) => Math.min(memMaxMb(), Math.max(MEM_MIN_MB, Math.round((Number(mb) || MEM_DEFAULT_MB) / MEM_STEP_MB) * MEM_STEP_MB));
let memLimitCache;
function memLimitMb() {
  if (memLimitCache === undefined) { try { memLimitCache = memClamp(JSON.parse(fs.readFileSync(memFile(), "utf8")).limitMb); } catch { memLimitCache = memClamp(MEM_DEFAULT_MB); } }
  return memLimitCache;
}
function gpuMemMb() {
  const gpu = app.getAppMetrics().find((m) => m.type === "GPU");
  return gpu ? Math.round((gpu.memory?.workingSetSize || 0) / 1024) : 0;
}
function memInfo() {
  return { limitMb: memLimitMb(), minMb: MEM_MIN_MB, maxMb: memMaxMb(), stepMb: MEM_STEP_MB, totalMb: Math.round(require("os").totalmem() / 1048576), gpuMb: gpuMemMb(), defaultMb: MEM_DEFAULT_MB };
}
let petSeen = new Map(), petBad = new Map(), lastGpuRestart = 0, lastPetRebuild = 0, checkingPets = false;
/** 重開顯示卡程式；重開後各隻桌寵會自己重建視窗（companion.js 的 child-process-gone）。 */
function restartGpu() {
  const gpu = app.getAppMetrics().find((m) => m.type === "GPU");
  if (!gpu) return false;
  try { process.kill(gpu.pid); } catch { return false; }
  lastGpuRestart = Date.now();
  return true;
}
function revivePets(why, gap) {
  petSeen.clear(); petBad.clear();
  const now = Date.now(), first = pets.values().next().value;
  if (now - lastGpuRestart >= gap && restartGpu()) { first?.log(`${why}：重開顯示卡程式，桌寵視窗跟著重建`); return; }
  for (const p of pets.values()) p.rebuild(why);
}
/** 玩家自己按的：一分鐘內只重開一次顯示卡程式，其餘只重建視窗。 */
function recallPets() { showAllPets(); lastPetRebuild = Date.now(); revivePets("手動叫回桌寵", 60000); }
async function checkPets() {
  if (checkingPets || quitting) return;
  checkingPets = true;
  try {
    // 顯示卡程式記憶體上限（使用者 2026-12-08：掛一整晚漲到 7.4 GB，重開後只剩約 350 MB）。
    // 超過就重開顯示卡程式（實測遊戲不斷線、三隻桌寵視窗都會自己重建），沒人用電腦時也要做
    let gpuMb = gpuMemMb();
    if (gpuMb > memLimitMb() && Date.now() - lastGpuRestart >= GPU_RESTART_GAP_MS) {
      petSeen.clear(); petBad.clear();
      if (restartGpu()) pets.values().next().value?.log(`顯示卡程式用了 ${(gpuMb / 1024).toFixed(1)} GB 記憶體：重開它釋放，桌寵視窗跟著重建（遊戲不斷線）`);
      return;
    }
    // 鎖定、螢幕關掉（沒人在用電腦）的時候本來就不會畫，不算
    if (powerMonitor && (powerMonitor.getSystemIdleState(60) === "locked" || powerMonitor.getSystemIdleTime() > 120)) { petSeen.clear(); petBad.clear(); return; }
    let stuck = false;
    for (const p of [...pets.values()]) {
      if(p.hidden()){petSeen.delete(p);petBad.delete(p);continue;}
      const h = await p.petHealth();
      const old = petSeen.get(p);
      if (!h) { petSeen.delete(p); petBad.delete(p); continue; }
      petSeen.set(p, { ...h, at: Date.now() });
      // 剛換視窗、或距離上次看太久／太短（剛睡醒）：這次只記
      if (!old || old.win !== h.win || Date.now() - old.at > PET_CHECK_MS * 2 || Date.now() - old.at < PET_CHECK_MS / 2) { petBad.delete(p); continue; }
      const bad = h.hidden || h.frames - old.frames < PET_MIN_FRAMES;
      petBad.set(p, bad ? (petBad.get(p) || 0) + 1 : 0);
      if (petBad.get(p) >= 2) stuck = true;
    }
    if (!stuck || quitting || Date.now() - lastPetRebuild < PET_REBUILD_GAP_MS) return;
    lastPetRebuild = Date.now();
    revivePets("桌寵畫面停住了", GPU_RESTART_GAP_MS);
  } finally { checkingPets = false; }
}
/** 系統匣選單用的平鋪版本。 */
function managerList() {
  const m = managerMenu();
  return [m.recall, m.update,m.team, m.guild, m.inv, m.manage, m.offlineAll].filter(Boolean);
}
function openAccounts() {
  if (accountsWin && !accountsWin.isDestroyed()) { accountsWin.show(); accountsWin.focus(); return; }
  accountsWin = new BrowserWindow({
    width: 760, height: 700, minWidth: 650, title: "桌寵管理", autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "accounts-preload.js") },
  });
  accountsWin.loadFile(path.join(__dirname, "ui", "accounts.html"));
  accountsWin.on("closed", () => { accountsWin = undefined; });
}
const fromAccounts = e => accountsWin && !accountsWin.isDestroyed() && e.sender === accountsWin.webContents;
// 右鍵「桌寵設定」→「釋放記憶體…」：拉條小視窗（使用者 2026-12-08）
let memWin;
function openMemory() {
  if (memWin && !memWin.isDestroyed()) { memWin.show(); memWin.focus(); return; }
  memWin = new BrowserWindow({
    width: 460, height: 400, resizable: false, title: "釋放記憶體", autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "memory-preload.js") },
  });
  memWin.loadFile(path.join(__dirname, "ui", "memory.html"));
  memWin.on("closed", () => { memWin = undefined; changed(); });
}
const fromMemory = e => memWin && !memWin.isDestroyed() && e.sender === memWin.webContents;
ipcMain.handle("memory:get", (e) => (fromMemory(e) ? memInfo() : null));
ipcMain.handle("memory:set", (e, mb) => {
  if (!fromMemory(e)) return null;
  const v = memClamp(mb);
  if (v !== memLimitMb()) {
    memLimitCache = v;
    try { fs.writeFileSync(memFile(), JSON.stringify({ limitMb: v })); } catch {}
    activePet()?.log(`釋放記憶體：上限改成 ${(v / 1024).toFixed(1)} GB`);
  }
  return memInfo();
});
function accountAction(name, action) {
  ipcMain.handle(name, (e, value) => {
    if (!fromAccounts(e)) return { error: "not allowed" };
    try { const extra = action(value) || {}; changed(); return { ...extra, ...accountsInfo() }; }
    catch (err) { return { error: err.message, ...accountsInfo() }; }
  });
}
accountAction("accounts:list", () => ({}));
accountAction("accounts:save", a => {
  const existing = a?.id && accounts.find(a.id);
  if (existing && pets.has(a.id) && existing.username.toLowerCase() !== String(a.username).trim().toLowerCase()) {
    throw new Error("請先關閉這個帳號的桌寵，再修改登入帳號");
  }
  return { ok: true, account: accounts.upsert(a || {}) };
});
accountAction("accounts:remove", id => { closePet(id); accounts.remove(id); });
accountAction("accounts:use", id => { openPet(id); });
accountAction("accounts:close", id => { closePet(id); });
// 隱藏／顯示桌面上的娃娃（背景照跑）；至少留一隻看得到
accountAction("accounts:visible", req => {
  const p=pets.get(req?.id??null);if(!p)throw new Error("這隻桌寵沒有開著");
  if(req.on===true){if(!p.show())throw new Error("桌寵還沒準備好，請稍後再試");}
  else if(!p.hidden()&&!hidePet(p.accountId))throw new Error("至少要留一隻桌寵顯示");
});
accountAction("accounts:login", id => { openPet(id).login(); });
accountAction("accounts:finish-login", id => { pets.get(id)?.finishLogin(); });
// ── 每個帳號的 VPN（WireGuard 設定檔）：存檔、移除、測試對外 IP、教學 ──
function samePlace(id, conf) {
  const c = vpn.parseConf(conf);
  return accounts.all().filter(a => a.id !== id && a.vpn).find(a => { try { const o = vpn.parseConf(accounts.vpnConf(a.id)); return o.host === c.host && o.publicKey === c.publicKey; } catch { return false; } });
}
accountAction("accounts:vpn-save", req => {
  const id = req?.id, text = String(req?.conf || "").trim();
  if (!accounts.find(id)) throw new Error("找不到這個帳號");
  const c = vpn.parseConf(text);
  const twin = samePlace(id, text);
  const a = accounts.setVpn(id, text, vpn.placeOf(c)); // 開著的桌寵沿用舊連線，關掉再開才換（不在掛機途中斷線）
  const open = pets.has(id);
  return { ok: true, saved: a.vpn, warn: twin ? `「${twin.label || twin.username}」也用同一個 VPN 位置，兩隻會是同一個 IP，請換一個國家／城市的設定檔` : "", reopen: open };
});
accountAction("accounts:vpn-remove", id => { accounts.setVpn(id, ""); return { ok: true, reopen: pets.has(id) }; });
// 走指定網卡（手機 USB 分享網路、第二條撥接…）：不經 VPN，直接用那張網卡的對外 IP
ipcMain.handle("accounts:net-list", async e => {
  if (!fromAccounts(e)) return { error: "not allowed" };
  try { return await vpn.interfacesWithIp(); } catch (err) { return { error: err.message, interfaces: [] }; }
});
accountAction("accounts:net-save", req => {
  const id = req?.id, name = String(req?.iface || "").trim();
  if (!accounts.find(id)) throw new Error("找不到這個帳號");
  if (!name) throw new Error("請先選一張網卡");
  const twin = accounts.all().find(a => a.id !== id && a.netIf === name);
  const a = accounts.setNetIf(id, name);
  return { ok: true, saved: a.vpn, warn: twin ? `「${twin.label || twin.username}」也走這張網卡，兩隻會是同一個 IP` : "", reopen: pets.has(id) };
});
// 選要開哪個角色：存起來（開桌寵、Chrome 登入都用它）；桌寵開著就馬上換
ipcMain.handle("accounts:pick-char", async (e, req) => {
  if (!fromAccounts(e)) return { error: "not allowed" };
  try {
    const id = req?.id, charId = String(req?.charId || "");
    accounts.setPick(id, charId);
    const pet = pets.get(id);
    const r = pet && charId ? await pet.pickChar(charId) : { later: true };
    if (r?.already) accounts.setPick(id, "");
    changed();
    return { ...(r || {}), open: !!pet, ...accountsInfo() };
  } catch (err) { return { error: err.message, ...accountsInfo() }; }
});
// 開關：關掉＝這隻改走電腦原本的網路，VPN／網卡設定留著；開著的桌寵要關掉再開才換
accountAction("accounts:net-on", req => {
  const id = req?.id;
  if (!accounts.find(id)) throw new Error("找不到這個帳號");
  accounts.setNetOn(id, !!req.on);
  return { ok: true, reopen: pets.has(id) };
});
ipcMain.handle("accounts:vpn-test", async (e, id) => {
  if (!fromAccounts(e)) return { error: "not allowed" };
  const spec = accounts.netSpec(id, true);
  if (!spec) return { error: "這個帳號還沒設定 VPN 或網卡" };
  try { return await vpn.test(id, spec, t => accountsWin?.webContents.send("accounts:vpn-status", t)); }
  catch (err) { return { error: `連不上：${err.message}` }; }
});
let vpnGuideWin;
ipcMain.handle("accounts:vpn-guide", e => {
  if (!fromAccounts(e)) return;
  if (vpnGuideWin && !vpnGuideWin.isDestroyed()) { vpnGuideWin.show(); vpnGuideWin.focus(); return; }
  vpnGuideWin = new BrowserWindow({ width: 900, height: 820, title: "VPN 設定教學", autoHideMenuBar: true, icon: path.join(__dirname, "build", "icon.png") });
  vpnGuideWin.loadFile(path.join(__dirname, "ui", "vpn-guide.html"));
  vpnGuideWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) require("electron").shell.openExternal(url); return { action: "deny" }; });
  vpnGuideWin.on("closed", () => { vpnGuideWin = undefined; });
});
// 管理頁只開遊戲，不顯示刻意隱藏的娃娃。
accountAction("accounts:show-game", id => { const p = pets.get(id) || openPet(id); selected = id; p.showGame(); });

// ── 組隊練功（ui/team.html）：指定一隻當隊長、勾選其他桌寵當隊員 ──
// 隊長桌寵建隊、邀請隊員，到齊（最多等 2 分鐘）後帶隊進私人房；隊員桌寵先回主城等邀請、自動接受、跟上隊長的房間，
// 倒下復活、補給完都回同一間（細節在 game-hook.js 的 teamTick）。只放記憶體，重開桌寵就結束。
let teamWin, teamTimer, selectedTeamGroup=1;
const teamGroups=[null,{current:null,pending:null,saved:null,draft:null},{current:null,pending:null,saved:null,draft:null}];
const teamSlot=(group=selectedTeamGroup)=>teamGroups[group];
// 每組最後一次組隊練功的設定（解散時記下），藏寶圖用光後「接回組隊練功」用（使用者 2026-12-17）
const lastTeams=[null,null,null];
const teamIds=t=>t?[t.leaderId,...(t.memberIds||[])]:[];
function teamConflict(ids,group){
  for(const other of [1,2])if(other!==group){
    const slot=teamSlot(other),used=new Set([slot.current,slot.pending,slot.saved,slot.draft].flatMap(teamIds));
    const id=ids.find(id=>used.has(id));if(id!==undefined)return {id,group:other};
  }
  return null;
}
function teamStatus() {
  const slot=teamSlot();
  return {pets:[...pets.values()].map(p=>p.teamInfo()),groupId:selectedTeamGroup,team:slot.current,draft:slot.draft,pending:slot.pending,
    teams:[1,2].map(groupId=>{const s=teamSlot(groupId);return {groupId,team:s.current||s.pending||s.saved,draft:s.draft,active:!!s.current,last:lastTeams[groupId]};})};
}
function sendTeamStatus() {
  if (teamWin && !teamWin.isDestroyed()) teamWin.webContents.send("team:status", teamStatus());
}
/** preset＝從小百科「打怪掉落」點過來：{ petId, mapName, mobName }，帶入那隻桌寵、地圖、怪物（使用者 2026-11-23）。 */
function openTeam(preset) { return openTraining("team", preset?.petId ?? selected, preset); }
// 同一個視窗切換頁面，各頁仍使用原本的設定與驗證。
let trainingWin, trainingTab = "team", trainingTarget;
const TRAINING_TABS = new Set(["team","solo","tower","auto","idle","guild"]);
function isTraining(sender) { return !!trainingWin && !trainingWin.isDestroyed() && sender === trainingWin.webContents; }
function openTraining(tab = "team", targetId = selected, preset) {
  if(!TRAINING_TABS.has(tab))return;
  if(pets.has(targetId))trainingTarget=targetId;
  else if(!pets.has(trainingTarget))trainingTarget=pets.keys().next().value;
  const previous=trainingTab;trainingTab=tab;
  let created=false;
  if(!trainingWin||trainingWin.isDestroyed()){
    created=true;
    const win=trainingWin=new BrowserWindow({width:760,height:840,title:"練功與公會設定",autoHideMenuBar:true,
      icon:path.join(__dirname,"build","icon.png"),webPreferences:{preload:path.join(__dirname,"training-preload.js")}});
    win.webContents.setAudioMuted(true);
    teamWin=win;teamTimer=setInterval(sendTeamStatus,2000);
    win.on("closed",()=>{if(trainingWin===win){trainingWin=undefined;teamWin=undefined;clearInterval(teamTimer);}});
  }
  const win=trainingWin;
  const sendPreset=()=>{if(preset&&trainingWin===win&&!win.isDestroyed()&&trainingTab==="team")win.webContents.send("team:preset",preset);};
  if(created||previous!==tab){
    if(preset)win.webContents.once("did-finish-load",()=>setTimeout(sendPreset,300));
    win.loadFile(path.join(__dirname,"ui",tab+".html"));
  }else {if(tab==="auto"||tab==="idle"||tab==="solo")win.webContents.send("training:target",trainingTarget);sendPreset();}
  win.show();win.focus();
}
const fromTeam=(e,req)=>isTraining(e.sender)&&trainingTab==="team"&&(req?.groupId===undefined||req.groupId===selectedTeamGroup);
const requestedGroup=req=>req?.groupId??selectedTeamGroup;
ipcMain.handle("training:context",e=>isTraining(e.sender)?{tab:trainingTab,targetId:trainingTarget}:null);
ipcMain.handle("training:open",(e,tab)=>{if(!isTraining(e.sender)||!TRAINING_TABS.has(tab))return {error:"not allowed"};openTraining(tab,trainingTarget);return {};});
// 設定頁直接讀取遊戲原生指定怪物，勾選立即同步，無須另選「沿用」。
ipcMain.handle("training:targets",async(e,req)=>{
  if(!isTraining(e.sender)||!["team","solo","auto"].includes(trainingTab))return {error:"not allowed"};
  const onTeam=trainingTab==="team",group=requestedGroup(req),slot=teamSlot(group);
  if(onTeam&&(!slot||group!==selectedTeamGroup))return {error:"組別已切換，請重新讀取"};
  if(trainingTab==="team"&&teamConflict([req?.petId],group))return {error:"這隻桌寵已在另一組"};
  const pet=pets.get(req?.petId);
  if(!pet||!["get","set"].includes(req?.method))return {error:"找不到這隻桌寵"};
  if(trainingTab!=="team"&&req.petId!==trainingTarget)return {error:"設定頁已切換桌寵，請重新讀取"};
  if(req.method==="get")return pet.nativeTargetsCall("get");
  const map=pet.teamInfo().huntMaps.find(m=>m.id===req.mapId),list=req.monsters;
  if(!map||!Array.isArray(list)||list.length>32||list.some(n=>!Number.isInteger(n)||!map.monsters.some(m=>m.no===n)))return {error:"指定怪物不在這張地圖"};
  const result=await pet.nativeTargetsCall("set",map.id,[...new Set(list)]);
  if(result?.error||!result?.available)return result;
  if(onTeam&&slot.current?.leaderId===req.petId){
    for(const id of slot.current.memberIds)pets.get(id)?.setNativeTarget(map.id,list);
  }
  return result;
});
function stopTeam(group=selectedTeamGroup){
  const slot=teamSlot(group);if(!slot)return;
  const was=slot.current||slot.saved;
  if(was&&Array.isArray(was.memberIds)&&was.memberIds.length)lastTeams[group]={leaderId:was.leaderId,memberIds:was.memberIds.slice(),mapId:was.mapId,mob:Number(was.reqMob)===-1?-1:(was.mob||0),bossFirst:was.bossFirst===true,spot:was.spot!==false,room:was.room||{kind:"private",tier:0}};
  for(const id of teamIds(slot.current))pets.get(id)?.setTeam(null,!slot.current.hold);
  slot.current=null;slot.pending=null;slot.saved=null;slot.draft=null;
  if(!teamGroups.slice(1).some(s=>s.current)){clearInterval(teamRelayTimer);teamRelayTimer=undefined;}
  persistTeams();
}
// 組隊練功中按「開始自動藏寶圖」（使用者 2026-12-17：組隊中按出發不理人）：遊戲隊伍不拆、不重組，
// 這一組先暫停（hold），藏寶圖（含依序使用、用光後的動作）都結束 15 秒後，照遊戲裡現在的隊長接回組隊。
const teamGroupOf=id=>[1,2].find(g=>teamIds(teamSlot(g).current).includes(id));
function teamHold(group,why){
  const c=teamSlot(group)?.current;if(!c)return;
  if(!c.hold){c.hold={at:Date.now(),busyAt:Date.now()};for(const id of teamIds(c)){const p=pets.get(id);p?.setTeam(null,false);p?.log?.("組隊："+why+"，組隊先暫停（不離開遊戲隊伍）");}}
  else c.hold.busyAt=Date.now();
  sendTeamStatus();
}
function teamResume(group,why){
  const slot=teamSlot(group),c=slot?.current;if(!c?.hold)return;
  delete c.hold;
  // 依序使用藏寶圖會轉隊長：遊戲裡的隊長是這一組的另一隻（而且能去這張圖）就照現在的隊長，不拆隊重組
  const ids=teamIds(c),L=pets.get(c.leaderId)?.teamInfo(),gl=L?.party?.leader;
  const nl=gl&&gl!==L.name?ids.find(id=>{const i=pets.get(id)?.teamInfo();return i&&i.name===gl&&i.status==="ingame"&&(i.huntMaps||[]).some(m=>m.id===c.mapId);}):undefined;
  if(nl!==undefined){c.leaderId=nl;c.memberIds=ids.filter(id=>id!==nl);if(slot.draft)Object.assign(slot.draft,{leaderId:nl,memberIds:c.memberIds});}
  c.dest=null;c.treasureSkip=Date.now();
  sendTeamRoles(group);
  for(const id of teamIds(c))pets.get(id)?.log?.("組隊："+why);
  pets.get(c.leaderId)?.say?.("第 "+group+" 組："+why);
  saveTeam(group);sendTeamStatus();
}
/** 停掉這一組桌寵的自動藏寶圖（組隊頁按「套用」＝直接照組隊走）。 */
async function teamTreasureCancel(ids){
  if(treasureChain&&treasureChain.order.some(id=>ids.includes(id)))treasureChain=null;
  if(treasureAfter&&treasureAfter.ids.some(id=>ids.includes(id)))treasureAfter=null;
  await Promise.all(ids.map(id=>pets.get(id)).filter(p=>p&&p.teamInfo().treasure?.job).map(p=>Promise.resolve(p.treasureCall("stop")).catch(()=>{})));
}
function teamHoldTick(){
  for(const group of [1,2]){
    const c=teamSlot(group)?.current;if(!c?.hold)continue;
    const ids=teamIds(c);
    const busy=(treasureChain&&treasureChain.order.some(id=>ids.includes(id)))||(treasureAfter&&treasureAfter.ids.some(id=>ids.includes(id)))||
      ids.some(id=>{const t=pets.get(id)?.teamInfo().treasure;return !!(t&&(t.job||t.inside||t.run?.open));});
    if(busy){c.hold.busyAt=Date.now();continue;}
    if(Date.now()-c.hold.busyAt<15000)continue;
    teamResume(group,"藏寶圖結束，接回組隊練功");
  }
}
// 遊戲裡已經是同一隊、只是隊長在這一組的另一隻（例如藏寶圖轉過隊長）：叫那隻把隊長轉給組隊的隊長，不離隊重組
const teamSyncAt=[0,0,0];
function teamLeaderSyncTick(){
  for(const group of [1,2]){
    const slot=teamSlot(group),c=slot?.current;
    if(!c||c.hold||slot.transferring||Date.now()-teamSyncAt[group]<15000)continue;
    const L=pets.get(c.leaderId)?.teamInfo();if(!L||L.status!=="ingame"||!L.name)continue;
    const pt=L.party;if(!pt||!pt.leader||pt.leader===L.name||!(pt.members||[]).includes(L.name))continue;
    const op=teamIds(c).map(id=>pets.get(id)).find(p=>p&&p.teamInfo().name===pt.leader&&p.teamInfo().status==="ingame");
    if(!op)continue;
    teamSyncAt[group]=Date.now();
    op.log?.("組隊：遊戲裡的隊長交給 "+L.name+"（同一隊，不重新組隊）");
    Promise.resolve(op.partyTransfer(L.name)).catch(()=>{});
  }
}
// 組隊全滅（使用者 2026-12-08）：同一組的桌寵都在線、全部倒下，就叫每隻立即回城（不等祭司、不等延遲）；
// 有人活過來才重新計算下一次全滅。
function teamWipeTick(){
  for(const group of [1,2]){
    const slot=teamSlot(group),t=slot?.current;if(!t||t.hold)continue;
    const ids=teamIds(t),infos=ids.map(id=>pets.get(id)?.teamInfo()).filter(i=>i&&i.status==="ingame");
    // 試煉之塔裡遊戲會原地復活（26 層起只能靠祭司），全倒也不拉回城
    if(ids.length<2||infos.length!==ids.length||!infos.every(i=>i.dead)||infos.some(i=>i.tower?.in||i.breath?.inside)){slot.wipeAt=0;continue;}
    if(slot.wipeAt||infos.every(i=>i.town))continue;
    slot.wipeAt=Date.now();
    for(const id of ids){const p=pets.get(id);p.log("組隊：全部倒下，立即全部回城");p.wipeRecall().catch(()=>{});}
    pets.get(t.leaderId)?.say?.("第 "+group+" 組全部倒下，全部回城");
  }
}
// 維護預告（使用者 2026-12-08）：遊戲 ops 封包帶 maint{start,end,text,active}。任一隻收到就先提醒一次，
// 剩 1 分鐘時執行「全部桌寵回到城內掛生產離線」。同一場維護只做一次。
const MAINT_LEAD_MS=60000;
let maintSeen=0,maintDone=0;
function maintTick(){
  if(quitting||!pets.size)return;
  const m=[...pets.values()].map(p=>p.maintInfo()).find(x=>x&&!x.active);
  if(!m)return;
  const left=m.start-Date.now(),when=new Date(m.start).toLocaleString("zh-TW",{hour12:false,month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
  if(maintSeen!==m.start&&left>MAINT_LEAD_MS){
    maintSeen=m.start;
    for(const p of pets.values())p.log("維護預告："+when+" 開始，剩 1 分鐘時全部回城掛生產");
  }
  if(maintDone===m.start||allOfflineRunning||left>MAINT_LEAD_MS||left<-5*60000)return;
  maintDone=m.start;
  for(const p of pets.values()){p.log("維護預告："+when+" 開始，全部回城掛生產");p.say("伺服器即將維護，全部回城掛生產");}
  offlineAllPets();
}
// 舊版單組 team.json 自動放到第 1 組；兩組各自儲存、恢復，不會互相搶桌寵。
const teamFile=()=>path.join(app.getPath("userData"),"team.json");
let teamResumeTimer;
function persistTeams(){
  const groups=[1,2].map(group=>{const s=teamSlot(group);return {team:s.saved,draft:s.draft,last:lastTeams[group]};});
  try{if(groups.some(g=>g.team||g.draft||g.last))fs.writeFileSync(teamFile(),JSON.stringify({version:2,selectedGroup:selectedTeamGroup,groups}));else fs.rmSync(teamFile(),{force:true});}catch{}
  if(groups.some(g=>g.team)&&!teamResumeTimer)teamResumeTimer=setInterval(resumeTeamTick,3000);
  else if(!groups.some(g=>g.team)&&teamResumeTimer){clearInterval(teamResumeTimer);teamResumeTimer=undefined;}
}
function saveTeam(group=selectedTeamGroup){
  const slot=teamSlot(group);slot.saved=slot.current?{...slot.current,dest:null,hold:undefined,treasureSkip:undefined}:slot.pending?{...slot.pending,dest:null}:null;persistTeams();
}
function petReady(id){const p=pets.get(id)?.teamInfo();return p&&p.status==="ingame"&&p.name?p:null;}
function applyTeam(t,memberIds,group=selectedTeamGroup){
  const slot=teamSlot(group),leader=pets.get(t.leaderId),L=petReady(t.leaderId);
  const map=L?.huntMaps.find(m=>m.id===t.mapId);if(!slot||!leader||!L||!map||teamConflict([t.leaderId,...memberIds],group))return false;
  const members=memberIds.map(petReady);if(members.some(m=>!m))return false;
  const shared={mapId:map.id,mob:t.mob||0,bossFirst:t.bossFirst===true,spot:t.spot!==false,room:t.room||{kind:"private",rev:0}};
  slot.current={...t,memberIds,mapName:map.name,dest:null};
  leader.setTeam({role:"leader",members:members.map(m=>m.name),mapName:map.name,...shared});
  for(const id of memberIds)pets.get(id).setTeam({role:"member",leader:L.name,...shared});
  startTeamRelay();sendTeamStatus();return true;
}
function resumeTeamTick(){
  if(quitting)return;
  for(const group of [1,2]){
    const slot=teamSlot(group);
    if(slot.pending&&!slot.current){
      const t=slot.pending;if(!petReady(t.leaderId))continue;
      const open=t.memberIds.filter(id=>pets.has(id));if(!open.length||open.some(id=>!petReady(id)))continue;
      if(t.waitLogin){
        // 按「開始組隊」時有人在登入排隊：全部進遊戲了才開團
        const map=petReady(t.leaderId).huntMaps.find(m=>m.id===t.mapId);
        if(!map){slot.pending=null;slot.saved=null;persistTeams();pets.get(t.leaderId)?.say?.("第 "+group+" 組沒開團：隊長的傳送清單沒有「"+t.mapName+"」，請重新選地圖");sendTeamStatus();continue;}
        const {waitLogin,reqMob,...plain}=t;
        if(applyTeam({...plain,mapName:map.name,startedAt:Date.now()},open,group)){
          slot.pending=null;applyTeamTargets(t.leaderId,open,map.id,reqMob,t.mob);saveTeam(group);
          pets.get(t.leaderId)?.say?.("排隊的角色都進遊戲了，第 "+group+" 組開團");
        }
        continue;
      }
      if(applyTeam(t,open,group)){slot.pending=null;pets.get(t.leaderId)?.say?.("第 "+group+" 組已自動接回組隊練功");}
    }else if(slot.current&&!slot.current.hold&&slot.saved?.leaderId===slot.current.leaderId){
      const late=slot.saved.memberIds.filter(id=>!slot.current.memberIds.includes(id)&&petReady(id));
      if(late.length)applyTeam(slot.current,[...slot.current.memberIds,...late],group);
    }
  }
}
function loadTeam(){
  let data;try{data=JSON.parse(fs.readFileSync(teamFile(),"utf8"));}catch{return;}
  const groups=data.version===2&&Array.isArray(data.groups)?data.groups:[{team:data}];
  for(const group of [1,2]){
    const entry=groups[group-1],slot=teamSlot(group);if(!entry)continue;
    const valid=t=>t&&Array.isArray(t.memberIds)&&typeof t.mapId==="string";
    const t=valid(entry.team)?entry.team:null,draft=valid(entry.draft)?entry.draft:null;
    if(teamConflict([...teamIds(t),...teamIds(draft)],group))continue;
    slot.saved=t;slot.pending=t;slot.draft=draft;
    if(valid(entry.last))lastTeams[group]=entry.last;
  }
  if([1,2].includes(data.selectedGroup))selectedTeamGroup=data.selectedGroup;
  if(teamGroups.slice(1).some(s=>s.saved)&&!teamResumeTimer)teamResumeTimer=setInterval(resumeTeamTick,3000);
}
ipcMain.handle("team:select",(e,group)=>{
  if(!fromTeam(e)||![1,2].includes(group))return {error:"組別不正確"};selectedTeamGroup=group;persistTeams();sendTeamStatus();return teamStatus();
});
ipcMain.handle("team:draft",(e,req)=>{
  if(!fromTeam(e,req))return {error:"組別已切換，請重新讀取"};
  const group=requestedGroup(req),slot=teamSlot(group);if(slot.current||slot.pending)return teamStatus();
  const ids=[req?.leaderId,...(Array.isArray(req?.memberIds)?req.memberIds:[])];
  if(ids.some(id=>!pets.has(id))||new Set(ids).size!==ids.length)return {error:"請選擇不同的桌寵"};
  const conflict=teamConflict(ids,group);if(conflict)return {error:"這隻桌寵已在第 "+conflict.group+" 組，不能重複選擇"};
  const info=pets.get(req.leaderId).teamInfo();if(req.mapId&&!teamMaps(info,ids.slice(1)).some(m=>m.id===req.mapId))return {error:"地圖不正確"};
  slot.draft={leaderId:req.leaderId,memberIds:ids.slice(1),mapId:req.mapId||"",mob:Number(req.mob)||0,bossFirst:req.bossFirst===true,spot:req.spot!==false,room:cleanTeamRoom(req.room,0)};
  persistTeams();sendTeamStatus();return teamStatus();
});
// 「儲存設定」（1.1.20，使用者 2026-12-18）：不開團，只把這組設定記成「藏寶圖用光後接回組隊」要用的設定（重開桌寵也記得）
ipcMain.handle("team:save",(e,req)=>{
  if(!fromTeam(e,req))return {error:"組別已切換，請重新讀取"};
  const group=requestedGroup(req),slot=teamSlot(group);
  const ids=[req?.leaderId,...(Array.isArray(req?.memberIds)?req.memberIds:[])];
  if(!pets.has(req?.leaderId))return {error:"請先選隊長"};
  if(ids.some(id=>!pets.has(id))||new Set(ids).size!==ids.length)return {error:"請選擇不同的桌寵"};
  if(ids.length<2)return {error:"至少要勾一隻其他桌寵當隊員"};
  const conflict=teamConflict(ids,group);if(conflict)return {error:"這隻桌寵已在第 "+conflict.group+" 組，不能重複選擇"};
  const map=teamMaps(pets.get(req.leaderId).teamInfo(),ids.slice(1)).find(m=>m.id===req.mapId);if(!map)return {error:"請選要去的練功地圖"};
  const t={leaderId:req.leaderId,memberIds:ids.slice(1),mapId:map.id,mob:Number(req.mob)===-1?-1:Math.max(0,Number(req.mob)||0),bossFirst:req.bossFirst===true,spot:req.spot!==false,room:cleanTeamRoom(req.room,0)};
  lastTeams[group]=t;
  if(!slot.current&&!slot.pending)slot.draft={...t};
  persistTeams();sendTeamStatus();
  return {...teamStatus(),saved:{group,mapName:map.name}};
});
ipcMain.handle("team:get", (e) => (fromTeam(e) ? teamStatus() : null));
// 登入排隊中（或連線中）的桌寵也能先按「開始組隊」：先記成 pending，等隊長和隊員全部進到遊戲後由 resumeTeamTick 自動開團（使用者 2026-12-06）
const TEAM_WAIT_STATUS = new Set(["queue", "connecting", "closed"]);
const teamWaiting = (p) => !!p && (p.status !== "ingame" || !p.name) && TEAM_WAIT_STATUS.has(p.status);
/** 練功地圖清單：隊長還在排隊時遊戲還沒給清單，先借同組／其他已進遊戲桌寵的清單選地圖，開團時再用隊長的清單核對。 */
function teamMaps(info, ids = []) {
  if (info?.huntMaps?.length) return info.huntMaps;
  const all = [...ids.map((id) => pets.get(id)?.teamInfo()), ...[...pets.values()].map((p) => p.teamInfo())];
  return all.find((p) => p?.huntMaps?.length)?.huntMaps || [];
}
/** 開團後套用遊戲原生指定怪物（mob＝-1 時用隊長遊戲裡勾的清單）。 */
function applyTeamTargets(leaderId, memberIds, mapId, reqMob, mobNo) {
  const leader = pets.get(leaderId); if (!leader) return;
  const native = Number(reqMob) === -1 && leader.teamInfo().nativeTargets?.available ? leader.teamInfo().nativeTargets.byMap[mapId] || [] : null;
  if (Number(reqMob) === -1 && !Array.isArray(native)) return;
  for (const id of [leaderId, ...memberIds]) pets.get(id)?.setNativeTarget(mapId, native || mobNo || 0);
}
ipcMain.handle("team:start", (e, req) => {
  if (!fromTeam(e,req)) return { error: "組別已切換，請重新讀取" };
  return startTeamReq(requestedGroup(req), req);
});
function startTeamReq(group, req) {
  const slot=teamSlot(group);
  const leader = pets.get(req?.leaderId ?? null);
  const L = leader?.teamInfo();
  if (!L) return { error: "找不到隊長的桌寵" };
  const leaderReady = L.status === "ingame" && !!L.name;
  if (!leaderReady && !teamWaiting(L)) return { error: "隊長的桌寵還沒登入（登入排隊中的可以先開始，進遊戲後自動開團）" };
  if(!Array.isArray(req.memberIds)||new Set([req.leaderId,...req.memberIds]).size!==req.memberIds.length+1)return {error:"同一隻桌寵不能重複選擇"};
  const memberIds = (Array.isArray(req.memberIds) ? req.memberIds : []).filter((id) => id !== req.leaderId && pets.has(id));
  const members = memberIds.map((id) => pets.get(id).teamInfo());
  if (!members.length) return { error: "至少要勾一隻其他桌寵當隊員" };
  const notReady = members.filter((m) => (m.status !== "ingame" || !m.name) && !teamWaiting(m));
  if (notReady.length) return { error: `這幾隻還沒登入：${notReady.map((m) => m.label).join("、")}（登入排隊中的可以先開始）` };
  if (members.length > 7) return { error: "遊戲隊伍最多 8 人" };
  const waiting = !leaderReady || members.some((m) => m.status !== "ingame" || !m.name);
  const map = (leaderReady ? L.huntMaps : teamMaps(L, memberIds)).find((m) => m.id === req.mapId);
  if (!map) return { error: "請選要去的練功地圖" };
  if (map.vault && map.closed) return { error: map.closed };
  // 指定怪物（這張圖的怪，0＝不指定）、倒下復活後走回倒下的地方（使用者 2026-11-22 加在組隊頁）
  const mobNo = Math.max(0,Number(req.mob)||0);
  const mob = mobNo && (map.monsters || []).find((m) => m.no === mobNo);
  if (mobNo && !mob) return { error: "指定的怪物不在這張地圖" };
  const spot = req.spot !== false;
  const room = cleanTeamRoom(req.room, 0);
  if (room.kind === "public" && members.length + 1 > 16) return { error: "公開房最多 16 人" };
  const conflict=teamConflict([req.leaderId,...memberIds],group);
  if(conflict)return {error:"桌寵已在第 "+conflict.group+" 組，不能重複加入"};
  stopTeam(group);
  slot.draft={...req,leaderId:req.leaderId,memberIds,mapId:map.id,room};
  lastTeams[group]={leaderId:req.leaderId,memberIds:memberIds.slice(),mapId:map.id,mob:Number(req.mob)===-1?-1:(mob?mob.no:0),bossFirst:req.bossFirst===true,spot,room}; // 藏寶圖用光後接回用（1.1.20）
  if (waiting) {
    // 有人還在排隊：先等，全部進遊戲後 resumeTeamTick 開團（隊長清單沒這張圖會在那時提示）
    slot.pending = { leaderId: req.leaderId, memberIds, mapId: map.id, mapName: map.name, mob: mob ? mob.no : 0, mobName: mob ? mob.name : "", reqMob: Number(req.mob) || 0,
      bossFirst: req.bossFirst === true, spot, room, dest: null, startedAt: Date.now(), waitLogin: true };
    saveTeam(group);
    sendTeamStatus();
    return { waiting: true };
  }
  slot.current = { leaderId: req.leaderId, memberIds, mapId: map.id, mapName: map.name, mob: mob ? mob.no : 0, mobName: mob ? mob.name : "", bossFirst: req.bossFirst === true, spot, room, dest: null, startedAt: Date.now() };
  const shared = { mapId: map.id, mob: mob ? mob.no : 0, bossFirst: req.bossFirst === true, spot, room };
  leader.setTeam({ role: "leader", members: members.map((m) => m.name), mapName: map.name, ...shared });
  for (const id of memberIds) pets.get(id).setTeam({ role: "member", leader: L.name, ...shared });
  applyTeamTargets(req.leaderId, memberIds, map.id, req.mob, mob ? mob.no : 0);
  startTeamRelay();
  saveTeam(group);
  sendTeamStatus();
  return {};
}
// 公開房組隊（使用者 2026-11-23）：遊戲自己去公開房不會通知隊友，所以由主程式把隊長進的公開房房號轉給隊員。
// room＝{ kind:"private" } 或 { kind:"public", no:房號（0＝快速加入） }；rev＝第幾次指定（組隊中換房間 +1）
function cleanTeamRoom(r, rev) {
  // best＝自動進人數最多、擠得下全隊的公開房（使用者 2026-11-23）；skip＝這次不要挑的房號（隊員進不去的那間）
  if (r && r.kind === "public" && r.best) return { kind: "public", no: 0, best: true, rev, ...(Number(r.skip) > 0 ? { skip: Math.floor(Number(r.skip)) } : {}) };
  if (r && r.kind === "public") return { kind: "public", no: Math.max(0, Math.min(1e6, Math.floor(Number(r.no) || 0))), rev };
  return { kind: "private", tier: Number.isInteger(r?.tier) && r.tier >= 0 && r.tier <= 3 ? r.tier : 0, rev };
}
let teamRelayTimer;
function startTeamRelay() {
  clearInterval(teamRelayTimer);
  teamRelayTimer = setInterval(() => {
    if(!teamGroups.slice(1).some(s=>s.current)){clearInterval(teamRelayTimer);teamRelayTimer=undefined;return;}
    for(const group of [1,2]){
      const slot=teamSlot(group);if(!slot.current)continue;
    const L = pets.get(slot.current.leaderId)?.teamInfo();
    // 自動進人最多的房間：隊員連續進不了隊長那間（滿了／解散了）→ 隊長換一間人最多、擠得下全隊的
    const cd = slot.current.dest;
    if (slot.current.room.best && cd && Date.now() > (slot.current.stuckAt || 0) + 60000 &&
        slot.current.memberIds.some((id) => pets.get(id)?.teamInfo()?.teamStuck === cd.no)) {
      slot.current.stuckAt = Date.now();
      const room = cleanTeamRoom({ kind: "public", best: true, skip: cd.no }, (slot.current.room.rev || 0) + 1);
      Object.assign(slot.current, { room, dest: null });
      const where = { mapId: slot.current.mapId, mapName: slot.current.mapName, mob: slot.current.mob || 0 };
      for (const id of [slot.current.leaderId, ...slot.current.memberIds]) pets.get(id)?.setTeamRoom(room, where);
      saveTeam(group);
      sendTeamStatus();
      continue;
    }
    const tr = slot.current.room.kind === "public" && L?.teamRoom && L.teamRoom.rev === slot.current.room.rev ? L.teamRoom : null;
    const dest = tr ? { mapId: tr.mapId, no: tr.no, code: tr.code } : null;
    if (!dest || JSON.stringify(dest) === JSON.stringify(slot.current.dest)) continue;
    slot.current.dest = dest;
    for (const id of slot.current.memberIds) pets.get(id)?.setTeamDest(dest);
    sendTeamStatus();
    }
  }, 2000);
}
// 組隊中隊長換房間：私人房／公開房 N／快速加入，隊員跟著過去
ipcMain.handle("team:room", async (e, req) => {
  if (!fromTeam(e,req)) return { error: "組別已切換，請重新讀取" };
  const group=requestedGroup(req),slot=teamSlot(group);
  if (!slot.current) return { error: "沒有在組隊" };
  const room = cleanTeamRoom(req, (slot.current.room?.rev || 0) + 1);
  if (room.kind === "public" && slot.current.memberIds.length + 1 > 16) return { error: "公開房最多 16 人" };
  // 組隊中也能換地圖（使用者 2026-11-23：「去哪練功」組隊中選不了）；指定怪物不在新地圖就改不指定
  const L = pets.get(slot.current.leaderId)?.teamInfo();
  const map = (L?.huntMaps || []).find((m) => m.id === (req?.mapId || slot.current.mapId));
  if (!map) return { error: "請選要去的練功地圖" };
  if (map.vault && map.closed) return { error: map.closed };
  const mobNo = Math.max(0,Number(req?.mob ?? slot.current.mob)||0);
  const mob = mobNo && (map.monsters || []).find((m) => m.no === mobNo);
  // 使用者 2026-12-17：按「套用」就直接執行：藏寶圖先停、組隊直接去新地點（treasureSkip：10 分鐘內不被藏寶圖拉回去）
  const c = slot.current, skip = Date.now();
  Object.assign(c, { room, dest: null, mapId: map.id, mapName: map.name, mob: mob ? mob.no : 0, mobName: mob ? mob.name : "", treasureSkip: skip });
  await teamTreasureCancel(teamIds(c));
  if (slot.current !== c) return { error: "這一組已經解散" };
  if (c.hold) teamResume(group, "按了套用，停止藏寶圖、直接去「" + map.name + "」");
  else {
    const where = { mapId: map.id, mapName: map.name, mob: mob ? mob.no : 0, treasureSkip: skip };
    pets.get(c.leaderId)?.setTeamRoom(room, where);
    for (const id of c.memberIds) pets.get(id)?.setTeamRoom(room, where);
  }
  const nativeList=Number(req.mob)===-1?L?.nativeTargets?.byMap?.[map.id]||[]:null;
  if(req.mob!==undefined)for(const id of [slot.current.leaderId,...slot.current.memberIds])pets.get(id)?.setNativeTarget(map.id,nativeList||(mob?mob.no:0));
  saveTeam(group);
  sendTeamStatus();
  return {};
});
/** 把第 group 組現在的隊長／隊員身分送給每隻桌寵（轉移隊長用）。 */
function sendTeamRoles(group,handover){
  const c=teamSlot(group).current,nameOf=id=>pets.get(id)?.teamInfo().name;
  const shared={mapId:c.mapId,mapName:c.mapName,mob:c.mob||0,bossFirst:c.bossFirst===true,spot:c.spot!==false,room:c.room,handover,...(c.treasureSkip?{treasureSkip:c.treasureSkip}:{})};
  pets.get(c.leaderId)?.setTeam({role:"leader",members:c.memberIds.map(nameOf).filter(Boolean),...shared});
  for(const id of c.memberIds)pets.get(id)?.setTeam({role:"member",leader:nameOf(c.leaderId),...shared,dest:c.dest||null});
}
// 轉移隊長（使用者 2026-11-30：每個隊員後面一個按鈕）：先讓全隊換好身分（換的途中不會以為跟錯隊伍而離隊），再由舊隊長在遊戲裡交棒；沒成功就換回來
ipcMain.handle("team:transfer",async(e,req)=>{
  if(!fromTeam(e,req))return {error:"組別已切換，請重新讀取"};
  const group=requestedGroup(req),slot=teamSlot(group),c=slot?.current,to=req?.memberId;
  if(!c)return {error:"沒有在組隊"};
  if(slot.transferring)return {error:"正在轉移隊長，請稍等"};
  if(c.hold)return {error:"藏寶圖進行中，組隊暫停：打完接回後再轉隊長"};
  if(!c.memberIds.includes(to))return {error:"只能轉給這一組的隊員"};
  const from=c.leaderId,F=pets.get(from)?.teamInfo(),T=petReady(to);
  if(!F||F.status!=="ingame"||!F.name)return {error:"現在的隊長還沒連上遊戲"};
  if(!T)return {error:"這隻桌寵還沒進到遊戲"};
  if(!T.huntMaps.some(m=>m.id===c.mapId))return {error:`${T.name} 不能去「${c.mapName}」`};
  const before={leaderId:from,memberIds:c.memberIds,room:c.room};
  const swap=(leaderId,memberIds,a,b)=>{
    Object.assign(c,{leaderId,memberIds});
    if(slot.draft)Object.assign(slot.draft,{leaderId,memberIds});
    sendTeamRoles(group,{from:a,to:b,until:Date.now()+60000,dest:c.room?.kind==="public"?c.dest:null});
    sendTeamStatus();
  };
  slot.transferring=true;
  try{
    // 指定房號的公開房：以全隊現在真正在的那間為準（原本那間滿了時隊長會換別間）
    if(c.room?.kind==="public"&&!c.room.best&&c.dest)c.room={...c.room,no:c.dest.no};
    swap(to,c.memberIds.map(id=>id===to?from:id),F.name,T.name);
    const r=await pets.get(from).partyTransfer(T.name);
    if(slot.current!==c)return {error:"轉移途中這一組已經解散"};
    if(r?.error){
      if(pets.has(from)&&c.leaderId===to&&c.memberIds.includes(from)){c.room=c.room?.rev===before.room?.rev?before.room:c.room;swap(from,c.memberIds.map(id=>id===from?to:id),T.name,F.name);}
      return {error:`轉移隊長沒成功：${r.error}`};
    }
    saveTeam(group);sendTeamStatus();
    return {name:T.name};
  }finally{slot.transferring=false;}
});
// 讀某張地圖的公開房（用指定那隻桌寵的遊戲連線）
// 組隊中勾選 BOSS 優先立即套用，不重建隊伍，也不重新進房。
ipcMain.handle("team:priority",(e,value)=>{
  const req=typeof value==="object"&&value!==null?value:null,on=req?req.on:value;
  if(!fromTeam(e,req))return {error:"not allowed"};
  const group=requestedGroup(req),slot=teamSlot(group);
  if(!slot.current)return {error:"沒有在組隊"};
  if(typeof on!=="boolean")return {error:"設定不正確"};
  slot.current.bossFirst=on;
  for(const id of [slot.current.leaderId,...slot.current.memberIds])pets.get(id)?.setTeamPriority(on);
  saveTeam(group);sendTeamStatus();return {};
});
ipcMain.handle("team:rooms", async (e, req) => {
  if (!fromTeam(e,req)) return { error: "not allowed" };
  const pet = pets.get(req?.petId ?? null);
  if (!pet) return { error: "找不到這隻桌寵" };
  if (typeof req.mapId !== "string" || !req.mapId) return { error: "請選地圖" };
  return pet.listRooms(req.mapId, req.after);
});
// 自己練功：每次只修改一隻桌寵，不改其他桌寵的地圖，也不解散其餘隊伍。
const fromSolo=e=>isTraining(e.sender)&&trainingTab==="solo";
ipcMain.handle("solo:get",e=>fromSolo(e)?{...teamStatus(),targetId:trainingTarget}:null);
ipcMain.handle("solo:select",(e,id)=>{if(!fromSolo(e)||!pets.has(id))return {error:"找不到這隻桌寵"};trainingTarget=id;return {};});
ipcMain.handle("solo:start",(e,req)=>{
  if(!fromSolo(e))return {error:"not allowed"};
  const p=pets.get(req?.petId),info=p?.teamInfo();
  if(!info||info.status!=="ingame"||!info.name)return {error:"這隻桌寵尚未進入遊戲"};
  const map=info.huntMaps.find(m=>m.id===req.mapId);
  if(!map)return {error:"請選擇這隻桌寵能前往的地圖"};
  if(map.vault&&map.closed)return {error:map.closed};
  const mobNo=Math.max(0,Number(req.mob)||0),mob=mobNo&&(map.monsters||[]).find(m=>m.no===mobNo);
  if(mobNo&&!mob)return {error:"指定怪物不在這張地圖"};
  for(const group of [1,2]){
    const slot=teamSlot(group),active=slot.current||slot.pending;
    if(active?.leaderId===req.petId)return {error:"這隻桌寵是第 "+group+" 組隊長，請先解散該組再自己練功"};
  }
  for(const group of [1,2]){
    const slot=teamSlot(group);
    if(![slot.current,slot.pending,slot.saved,slot.draft].some(t=>teamIds(t).includes(req.petId)))continue;
    for(const field of ["current","pending","saved","draft"]){
      const t=slot[field];if(!t)continue;
      if(t.leaderId===req.petId&&field==="draft")slot.draft=null;
      else slot[field]={...t,memberIds:t.memberIds.filter(id=>id!==req.petId)};
    }
    if(slot.current){pets.get(slot.current.leaderId)?.setTeamMembers(slot.current.memberIds.map(id=>pets.get(id)?.teamInfo().name).filter(Boolean));saveTeam(group);}
    else persistTeams();
  }
  p.goSolo({mapId:map.id,mapName:map.name,mob:mob?mob.no:0,mobName:mob?mob.name:"",bossFirst:req.bossFirst===true,spot:req.spot!==false,room:req.room?.kind==="private"?cleanTeamRoom(req.room,0):{kind:"public"},keepNativeTargets:Number(req.mob)===-1});
  trainingTarget=req.petId;sendTeamStatus();return {name:info.name,mapName:map.name};
});
// ── 試煉之塔（使用者 2026-12-09：遊戲「傳送 → 副本」）：一隻＝單人進塔；多隻＝同一個遊戲隊伍一起進（最多 4 人）。
// 隊伍用遊戲裡現有的隊伍（通常是「組隊練功」組好的），隊長＝遊戲隊伍的隊長；細節在 game-hook.js 的 TOWER-BEGIN。
const fromTower=e=>isTraining(e.sender)&&trainingTab==="tower";
const TOWER_LEVELS=[60,90,120];
ipcMain.handle("tower:get",e=>{
  if(!fromTower(e))return null;
  return {targetId:trainingTarget,treasureChain:treasureChainView(),treasureAfter:treasureAfter?{mode:treasureAfter.mode}:null,treasureStats:treasureStatsView(),pets:[...pets.values()].map(p=>{const i=p.teamInfo();return {accountId:i.accountId,label:i.label,name:i.name,level:i.level,classId:i.classId,status:i.status,dead:i.dead,town:i.town,mapName:i.mapName,party:i.party,tower:i.tower,breath:i.breath,treasure:i.treasure};})};
});
ipcMain.handle("tower:breath",async(e,id,diff,repeat)=>{
  if(!fromTower(e)||!Number.isInteger(diff)||diff<0||diff>2)return {error:"無效的副本要求"};
  const p=pets.get(id);
  if(!p||p.teamInfo().tower?.job)return {error:"角色已離線或準備進塔中"};
  // 使用者 2026-12-16：龍息躲避戰要開著遊戲視窗才偵測得到預警，進場就叫出遊戲視窗並說明
  p.showGame();
  const r=await p.breathEnter(diff,!!repeat);
  if(r?.ok&&trainingWin&&!trainingWin.isDestroyed())dialog.showMessageBox(trainingWin,{type:"info",title:"龍息躲避戰",buttons:["知道了"],
    message:"已叫出「"+(p.teamInfo().name||p.teamInfo().label)+"」的遊戲視窗",
    detail:"龍息躲避戰要開著遊戲視窗，桌寵才偵測得到地上的預警並自動閃避。\n挑戰期間請不要把遊戲視窗藏起來或縮到最小，否則可能閃不掉。"+(repeat?"\n\n已勾「打到通關為止」：沒撐滿會自動回主城再挑戰，每次進場也會再叫出遊戲視窗。":"")}).catch(()=>{});
  return r;
});
ipcMain.handle("tower:breathQuota",async(e,id)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const p=pets.get(id);if(!p)return {error:"找不到這隻桌寵"};
  return p.breathQuota();
});
ipcMain.handle("tower:breathStop",async(e,id)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const p=pets.get(id);if(!p)return {error:"找不到這隻桌寵"};
  return p.breathStop();
});
// 自動藏寶圖（使用者 2026-12-16，game-hook.js 的 TREASURE-BEGIN）：單人，開了就自動鑑定、出發、打完換下一張
ipcMain.handle("tower:treasure",async(e,id,req)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const p=pets.get(id);if(!p)return {error:"找不到這隻桌寵"};
  const i=p.teamInfo();
  if(req?.act==="after"){
    if(!treasureAfter)return {ok:true,none:true};
    treasureAfter.mode=TREASURE_AFTER.includes(req.after)?req.after:"";
    return {ok:true};
  }
  if(req?.act==="stop"){
    treasureAfter=null;
    if(treasureChain){const cur=pets.get(treasureChain.order[treasureChain.idx]);treasureChain=null;if(cur&&cur!==p)await cur.treasureCall("stop");}
    return p.treasureCall("stop");
  }
  if(treasureChain)return {error:"「依序使用隊伍中所有的藏寶圖」進行中，請先停止"};
  if(req?.chain){
    // 使用者 2026-12-16：依序用隊伍裡每隻角色的藏寶圖（照遊戲隊伍名單由上往下），用完換下一隻並轉成隊長
    const pt=i.treasure?.party;
    if(!pt)return {error:"這隻不在隊伍裡：先在「拉進隊伍」勾隊員（按開始會自動拉），再開始"};
    const order=pt.members.map(n=>[...pets.values()].find(x=>x.teamInfo().name===n&&x.teamInfo().status==="ingame")).filter(Boolean).map(x=>x.teamInfo().accountId);
    if(order.length<2)return {error:"隊伍裡只有這一隻是這台電腦的桌寵"};
    treasureChain={order,idx:-1,identify:req?.identify!==false,pick:treasurePickOf(req),used:0,at:0,log:[],starter:i.accountId};
    treasureAfter=null;
    const r=await treasureChainNext();
    if(r?.error)treasureChain=null;
    else treasureAfterSet(req.after,p,true,order);
    return r;
  }
  const r=await treasureBegin(p,req?.identify!==false,treasurePickOf(req));
  if(!r?.error)treasureAfterSet(req?.after,p,false,null);
  return r;
});
// 藏寶圖用光後（使用者 2026-12-17）：team＝接回組隊練功、solo＝接回單人練功、life＝回城掛生活技能並關閉桌寵。
// 只有「用光」才做；按停止、失敗停下都不做。對象＝這次一起打藏寶圖的自己的桌寵（用圖的人＋同隊的）。
const TREASURE_AFTER=["team","solo","life"];
let treasureAfter=null;
function treasureAfterSet(mode,p,chain,order){
  if(!TREASURE_AFTER.includes(mode)){treasureAfter=null;return;}
  const i=p.teamInfo(),names=new Set(i.treasure?.party?.members||[]);
  const ids=[...new Set([p.accountId,...(order||[]),...[...pets.values()].filter(x=>names.has(x.teamInfo().name)).map(x=>x.teamInfo().accountId)])];
  treasureAfter={mode,leaderId:p.accountId,ids,chain,at:Date.now(),doneAt:0};
}
function treasureAfterTick(){
  const a=treasureAfter;if(!a||a.running)return;
  if(a.chain){
    if(treasureChain)return;
    if(!a.doneAt){treasureAfter=null;return;} // 依序使用被停掉
  }else if(!a.doneAt){
    const i=pets.get(a.leaderId)?.teamInfo();
    if(!i||i.status!=="ingame"){if(Date.now()-a.at>600000)treasureAfter=null;return;}
    if(i.treasure?.job)return;
    const last=i.treasure?.last;
    if(last&&last.at>=a.at-2000){if(!last.ok){treasureAfter=null;return;}a.doneAt=Date.now();}
    else{if(Date.now()-a.at>60000)treasureAfter=null;return;}
  }
  // 用光後遊戲會先回原本的練功圖：等 15 秒、等大家都出藏寶圖再接下一步
  const list=a.ids.map(id=>pets.get(id)).filter(Boolean);
  if(Date.now()-a.doneAt<15000||list.some(p=>p.teamInfo().treasure?.inside&&Date.now()-a.doneAt<180000))return;
  if(!a.mode){treasureAfter=null;return;}
  a.running=true;
  treasureAfterRun(a,list).catch(e=>{for(const p of list)p.log?.("藏寶圖用光後的動作沒完成："+(e?.message||e));}).finally(()=>{if(treasureAfter===a)treasureAfter=null;sendTeamStatus();});
}
/** 從遊戲隊伍組出組隊練功設定（隊長＝遊戲隊長、隊員＝同隊的自己的桌寵、地圖＝隊長設定的練功圖或最後的練功圖），組不出來回 null。 */
function treasureTeamFromParty(list,busy){
  for(const p of list){
    const pt=p.teamInfo().party;if(!pt||!pt.leader||!Array.isArray(pt.members))continue;
    const all=[...pets.values()].filter(x=>x.teamInfo().status==="ingame"&&pt.members.includes(x.teamInfo().name));
    const L=all.find(x=>x.teamInfo().name===pt.leader);if(!L||all.length<2)continue;
    const ids=all.map(x=>x.accountId);if(ids.some(busy))continue;
    const li=L.teamInfo(),maps=li.huntMaps||[];
    const cand=[li.huntMap,li.lastHuntMap?.id,...all.map(x=>x.teamInfo().huntMap),...all.map(x=>x.teamInfo().lastHuntMap?.id)].filter(Boolean);
    const map=cand.map(id=>maps.find(m=>m.id===id)).find(Boolean);if(!map)continue;
    const mob=li.huntMap===map.id&&li.huntMob&&(map.monsters||[]).some(m=>m.no===li.huntMob)?li.huntMob:0;
    return {leaderId:L.accountId,memberIds:ids.filter(id=>id!==L.accountId),mapId:map.id,mob,bossFirst:li.bossFirst===true,spot:li.spot!==false,room:li.huntRoom?.kind==="private"?li.huntRoom:{kind:"private",tier:0}};
  }
  return null;
}
async function treasureAfterRun(a,list){
  const leader=pets.get(a.leaderId);
  const held=[1,2].filter(g=>{const c=teamSlot(g).current;return c?.hold&&teamIds(c).some(id=>a.ids.includes(id));});
  if(a.mode==="team"&&held.length){treasureAfter=null;for(const g of held)teamResume(g,"藏寶圖用光，接回組隊練功");return;}
  for(const g of held)stopTeam(g);
  if(a.mode==="life"){
    for(const p of list){p.log?.("藏寶圖用光：回城掛生活技能並關閉桌寵");}
    await Promise.allSettled(list.map(p=>p.closeAfterOfflineLife()));
    return;
  }
  if(a.mode==="team"){
    const busy=id=>[1,2].some(g=>{const s=teamSlot(g);return [s.current,s.pending].flatMap(teamIds).includes(id);});
    // 1.1.20（使用者 2026-12-18）：藏寶圖打到一半就按了「開始組隊」→ 組隊已經在跑，照組隊走就好，不要報找不到設定
    const running=[1,2].find(g=>{const s=teamSlot(g),c=s.current||s.pending;return c&&teamIds(c).includes(a.leaderId);});
    if(running){const c=teamSlot(running).current||teamSlot(running).pending;for(const id of teamIds(c))pets.get(id)?.log?.("藏寶圖用光：第 "+running+" 組組隊練功已在進行，接著打組隊地圖");return;}
    let group=[1,2].find(g=>{const t=lastTeams[g];return t&&!teamIds(t).some(busy)&&a.ids.some(id=>teamIds(t).includes(id));});
    // 使用者 2026-12-17（1.1.16）：沒有上次的組隊練功設定，但遊戲裡已經是同一隊 → 照遊戲隊伍（隊長＝遊戲隊長）回隊長的練功圖開團
    if(!group){
      const fb=treasureTeamFromParty(list,busy);
      const g=fb&&[1,2].find(g=>{const s=teamSlot(g);return !s.current&&!s.pending&&!teamConflict(teamIds(fb),g);});
      if(fb&&g){lastTeams[g]=fb;group=g;for(const p of list)p.log?.("藏寶圖用光：沒有上次的組隊設定，照遊戲裡現在的隊伍接回組隊練功");}
    }
    if(!group){for(const p of list)p.log?.("藏寶圖用光：找不到這幾隻的組隊設定，請到「組隊練功」選好隊員和地圖按「儲存設定」");leader?.say?.("藏寶圖用光了，找不到上次的組隊設定");return;}
    const t=lastTeams[group];
    const r=startTeamReq(group,{...t,memberIds:t.memberIds.filter(id=>pets.has(id))});
    const text=r?.error?"藏寶圖用光：接回第 "+group+" 組組隊練功沒成功（"+r.error+"）":"藏寶圖用光：接回第 "+group+" 組組隊練功";
    for(const id of teamIds(t))pets.get(id)?.log?.(text);
    pets.get(t.leaderId)?.say?.(text);
    return;
  }
  // solo：各自離開隊伍，回自己設定的練功圖（沒設定就回最後的練功圖）
  for(const p of list){
    const i=p.teamInfo();
    if(i.status!=="ingame"||[1,2].some(g=>{const s=teamSlot(g);return [s.current,s.pending].flatMap(teamIds).includes(i.accountId);}))continue;
    const map=i.huntMaps.find(m=>m.id===(i.huntMap||i.lastHuntMap?.id));
    if(!map){p.log?.("藏寶圖用光：沒有記錄練功地圖，請到「自己練功」選地圖");continue;}
    const mob=i.huntMob&&(map.monsters||[]).find(m=>m.no===i.huntMob);
    p.goSolo({mapId:map.id,mapName:map.name,mob:mob?mob.no:0,mobName:mob?mob.name:"",bossFirst:i.bossFirst,spot:i.spot,room:i.huntRoom,keepNativeTargets:true});
    p.log?.("藏寶圖用光：接回單人練功");
  }
}
// 藏寶圖頁「拉進隊伍」（使用者 2026-12-16）：選的那隻當隊長，勾的桌寵接受邀請（不用去組隊頁）
ipcMain.handle("tower:treasureParty",async(e,leaderId,memberIds)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const L=pets.get(leaderId);if(!L)return {error:"找不到隊長這隻桌寵"};
  const li=L.teamInfo();if(li.status!=="ingame")return {error:"隊長還沒進遊戲"};
  if(!Array.isArray(memberIds)||!memberIds.length)return {error:"請勾要拉進隊伍的桌寵"};
  const ms=memberIds.filter(id=>id!==leaderId).map(id=>pets.get(id)).filter(Boolean).slice(0,15);
  // 使用者 2026-12-17：遊戲裡已經在同一隊的就不再跑組隊流程
  const lp=li.party;
  if(lp&&lp.leader===li.name&&ms.every(p=>lp.members.includes(p.teamInfo().name)))return {ok:true,already:true};
  // 使用者 2026-12-17（1.1.16）：大家已經在同一隊、只是隊長是另一隻自己的桌寵 → 把隊長轉過來，不拆隊重組
  if(lp&&lp.leader&&lp.leader!==li.name&&ms.every(p=>lp.members.includes(p.teamInfo().name))){
    const op=[...pets.values()].find(x=>x!==L&&x.teamInfo().name===lp.leader&&x.teamInfo().status==="ingame");
    if(op){
      const r=await op.partyTransfer(li.name);
      if(r?.error)return {error:"已經在同一隊，但轉隊長沒有成功（"+r.error+"）"};
      op.log?.("藏寶圖：已經在同一隊，把隊長交給 "+li.name+"（不重新組隊）");
      return {ok:true,already:true,transferred:true};
    }
  }
  const busyTeam=[leaderId,...memberIds].find(id=>[1,2].some(g=>{const s=teamSlot(g);return [s.current,s.pending].flatMap(teamIds).includes(id);}));
  if(busyTeam!==undefined)return {error:"有桌寵在組隊練功中、但不在同一個遊戲隊伍，請先到組隊那邊解散"};
  const infos=ms.map(p=>p.teamInfo());
  const off=infos.find(i=>i.status!=="ingame");if(off)return {error:(off.name||off.label)+" 還沒進遊戲"};
  // 隊員同時先離開舊隊伍、等邀請（原本先邀請才離隊，還在別隊的會 PARTY_IN；隊長那邊會重邀）
  const joins=ms.map(p=>Promise.resolve(p.treasureParty({act:"join",from:li.name})).catch(e=>({error:String(e)})));
  const r=await L.treasureParty({act:"lead",names:infos.map(i=>i.name)});
  if(r?.error){await Promise.allSettled(joins);return {error:"建隊／邀請沒成功（"+r.error+"）"};}
  const res=await Promise.all(joins);
  const bad=res.map((x,k)=>x?.error?infos[k].name+"："+x.error:null).filter(Boolean);
  return bad.length?{error:"有人沒加入（"+bad.join("；")+"）"}:{ok:true};
});
let treasureChain=null;
// 藏寶圖稀有度統計（使用者 2026-12-16）：記到按「重置藏寶圖計算」為止，存在使用者資料夾
const treasureStatsFile=()=>path.join(app.getPath("userData"),"treasure-stats.json");
let treasureStats=null;
function treasureStatsLoad(){
  if(treasureStats)return treasureStats;
  try{treasureStats=JSON.parse(fs.readFileSync(treasureStatsFile(),"utf8"));}catch{}
  if(!treasureStats||typeof treasureStats!=="object"||!Array.isArray(treasureStats.counts))treasureStats={since:Date.now(),counts:[0,0,0,0],names:[],seen:{}};
  if(!treasureStats.seen||typeof treasureStats.seen!=="object")treasureStats.seen={};
  return treasureStats;
}
function treasureStatsSave(){try{fs.writeFileSync(treasureStatsFile(),JSON.stringify(treasureStats));}catch{}}
function treasureStatsTick(){
  const st=treasureStatsLoad();let changed=false;
  for(const p of pets.values()){
    const i=p.teamInfo(),t=i.treasure;if(!t||!Array.isArray(t.opened))continue;
    if(Array.isArray(t.rarityNames)&&t.rarityNames.length&&t.rarityNames.join()!==st.names.join()){st.names=t.rarityNames.slice(0,8).map(String);changed=true;}
    for(const o of t.opened){
      if(!o||!Number.isFinite(o.at)||o.at<st.since)continue;
      const k=i.accountId+":"+o.at;if(st.seen[k])continue;
      st.seen[k]=1;const r=Number.isInteger(o.rarity)&&o.rarity>=0&&o.rarity<8?o.rarity:0;
      while(st.counts.length<=r)st.counts.push(0);
      st.counts[r]+=1;changed=true;
    }
  }
  const keys=Object.keys(st.seen);if(keys.length>500)for(const k of keys.slice(0,keys.length-300))delete st.seen[k];
  if(changed)treasureStatsSave();
}
function treasureStatsView(){const st=treasureStatsLoad();return {since:st.since,counts:st.counts.slice(),names:st.names.slice()};}
ipcMain.handle("tower:treasureReset",e=>{
  if(!fromTower(e))return {error:"not allowed"};
  treasureStats={since:Date.now(),counts:[0,0,0,0],names:treasureStatsLoad().names,seen:{}};
  treasureStatsSave();
  return {ok:true};
});
function treasureChainView(){
  if(!treasureChain)return null;
  const names=treasureChain.order.map(k=>pets.get(k)?.teamInfo().name||"?");
  return {names,idx:treasureChain.idx,used:treasureChain.used,starter:treasureChain.starter??null};
}
const treasureHasMaps=(i,identify)=>{const c=i.treasure?.counts;return !!c&&(c.maps>0||(identify&&c.unid>0)||!!i.treasure?.run?.open);};
/** 依序：換下一隻有藏寶圖的角色，轉隊長並開始；都沒有就結束。 */
async function treasureChainNext(){
  const c=treasureChain;if(!c)return {error:"已停止"};
  for(let k=c.idx+1;k<c.order.length;k++){
    const p=pets.get(c.order[k]);if(!p)continue;
    const i=p.teamInfo();
    if(i.status!=="ingame"||!treasureHasMaps(i,c.identify))continue;
    c.idx=k;c.at=Date.now();
    const r=await treasureBegin(p,c.identify,c.pick);
    if(r?.error){p.logGame?.("藏寶圖：依序使用沒有開始（"+r.error+"），換下一隻");continue;}
    c.used+=1;
    return {ok:true,name:i.name};
  }
  const first=c.idx<0;treasureChain=null;
  if(!first&&treasureAfter&&treasureAfter.chain)treasureAfter.doneAt=Date.now();
  return first?{error:"隊伍裡沒有人身上有藏寶圖"}:{ok:true,done:true};
}
function treasureChainTick(){
  const c=treasureChain;if(!c||c.busy||c.idx<0||Date.now()-c.at<15000)return;
  const p=pets.get(c.order[c.idx]);
  const i=p?.teamInfo();
  if(i&&i.status==="ingame"&&i.treasure?.job)return;
  // 這隻用完了（或停了）→ 換下一隻
  c.busy=true;
  treasureChainNext().catch(()=>{}).finally(()=>{if(treasureChain===c)c.busy=false;});
}
/** 開始一隻的自動藏寶圖；在隊伍裡但不是隊長，就請當隊長的桌寵轉過來（用藏寶圖的人當隊長）。 */
/** 使用順序（1.1.20）：low＝最低等稀有度先、high＝最高等先、""＝背包順序。 */
const treasurePickOf=req=>["low","high"].includes(req?.pick)?req.pick:"";
async function treasureBegin(p,identify,pick=""){
  const i=p.teamInfo();
  if(i.status!=="ingame")return {error:"還沒進遊戲"};
  if(i.tower?.in||i.tower?.job)return {error:"正在試煉之塔"};
  if(i.breath?.inside||i.breath?.repeat)return {error:"正在龍息躲避戰"};
  if([1,2].some(g=>teamIds(teamSlot(g).pending).includes(i.accountId)))return {error:"這隻的組隊練功還在等登入，請先解散組隊"};
  // 使用者 2026-12-17：組隊練功中按出發就直接打（遊戲裡已經是同一隊，不重新組隊）：這一組先暫停，打完接回
  const tg=teamGroupOf(i.accountId);
  if(tg){const held=!!teamSlot(tg).current.hold;teamHold(tg,"開始自動藏寶圖");if(!held)await new Promise(r=>setTimeout(r,1000));}
  // 使用者 2026-12-16：用藏寶圖的人當隊長 → 在隊伍裡但不是隊長，請當隊長的桌寵把隊長轉過來
  const pt=i.treasure?.party;
  if(pt&&pt.leader&&pt.leader!==i.name){
    const lp=[...pets.values()].find(x=>x!==p&&x.teamInfo().name===pt.leader&&x.teamInfo().status==="ingame");
    if(!lp)return {error:"隊長「"+pt.leader+"」不是這台電腦的桌寵，請先讓這隻當隊長"};
    if(lp.teamInfo().treasure?.job)return {error:"隊長「"+pt.leader+"」正在跑自動藏寶圖，請先停掉"};
    const r=await lp.partyTransfer(i.name);
    if(r?.error)return {error:"轉隊長沒有成功（"+r.error+"）"};
    await new Promise(r=>setTimeout(r,1500));
  }
  return p.treasureCall("start",{identify,pick});
}
// 藏寶圖卡住修正（使用者 2026-12-17：組隊後按開始卻不出發）：跑自動藏寶圖的這隻在隊伍裡只是隊員，
// 隊長是自己另一隻桌寵、而且隊長沒在跑自動藏寶圖（也不在藏寶圖裡）→ 等 15 秒後請隊長把隊長轉過來（每隻 60 秒最多一次）。
// 依序使用中不管（treasureChainTick 自己轉隊長）。
const treasureLeadFix=new Map();
function treasureLeadFixTick(){
  if(treasureChain)return;
  for(const p of pets.values()){
    const i=p.teamInfo(),t=i.treasure,lead=t?.job?.lead;
    if(i.status!=="ingame"||!lead||t.inside){treasureLeadFix.delete(i.accountId);continue;}
    const lp=[...pets.values()].find(x=>x!==p&&x.teamInfo().name===lead&&x.teamInfo().status==="ingame");
    const li=lp?.teamInfo();
    if(!lp||li.treasure?.job||li.treasure?.inside||(li.treasure?.run&&li.treasure.run.open)){treasureLeadFix.delete(i.accountId);continue;}
    const f=treasureLeadFix.get(i.accountId)||{since:Date.now(),at:0};treasureLeadFix.set(i.accountId,f);
    if(Date.now()-f.since<15000||Date.now()-f.at<60000)continue;
    f.at=Date.now();
    p.log?.("藏寶圖：這隻在跑自動藏寶圖卻是隊員，隊長 "+lead+" 沒在跑，請隊長轉給 "+i.name);
    Promise.resolve(lp.partyTransfer(i.name)).then(r=>{if(r?.error)p.log?.("藏寶圖：轉隊長沒有成功（"+r.error+"）");}).catch(()=>{});
  }
}
// 藏寶圖：隊長在自己開的藏寶圖裡，同隊的其他桌寵跟進去（每隻 30 秒最多叫一次）
const treasureFollowAt=new Map();
// 自己的桌寵（沒在組隊練功）收到另一隻自己的桌寵發的邀請：自動接受（使用者 2026-12-16：在遊戲裡用劍士邀請，其他兩隻沒過去）
const treasureAskAt=new Map();
function treasureAskTick(){
  const list=[...pets.values()].map(p=>({p,i:p.teamInfo()})).filter(x=>x.i.status==="ingame");
  const names=new Set(list.map(x=>x.i.name));
  for(const M of list){
    const from=M.i.treasure?.ask;if(!from||!names.has(from)||from===M.i.name)continue;
    if([1,2].some(g=>{const s=teamSlot(g);return [s.current,s.pending].flatMap(teamIds).includes(M.i.accountId);}))continue;
    const k=M.i.accountId+":"+from,last=treasureAskAt.get(k)||0;if(Date.now()-last<30000)continue;
    treasureAskAt.set(k,Date.now());
    Promise.resolve(M.p.treasureParty({act:"join",from})).catch(()=>{});
  }
}
function treasureFollowTick(){
  const list=[...pets.values()].map(p=>({p,i:p.teamInfo()})).filter(x=>x.i.status==="ingame");
  for(const L of list){
    const t=L.i.treasure;
    if(!t?.inside||!t.run?.place||!t.run.own||!(t.run.state===0||t.run.state===1)||t.party?.leader!==L.i.name)continue;
    for(const M of list){
      if(M===L||!t.party.members.includes(M.i.name)||M.i.treasure?.inside||M.i.tower?.in||M.i.breath?.inside||M.i.dead)continue;
      {const g=teamGroupOf(M.i.accountId),c=g&&teamSlot(g).current;if(c&&!c.hold&&c.treasureSkip&&Date.now()-c.treasureSkip<600000)continue;}
      const k=M.i.accountId,last=treasureFollowAt.get(k)||0;
      if(Date.now()-last<30000)continue;
      treasureFollowAt.set(k,Date.now());
      Promise.resolve(M.p.treasureFollow(L.i.name,t.run.place)).catch(()=>{});
    }
  }
}
ipcMain.handle("tower:quota",async(e,id)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const p=pets.get(id);if(!p)return {error:"找不到這隻桌寵"};
  return p.towerCall("quota");
});
ipcMain.handle("tower:start",async(e,req)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const ids=Array.isArray(req?.petIds)?[...new Set(req.petIds)].filter(id=>pets.has(id)):[];
  const diff=Number(req?.diff),floor=Number(req?.floor)||1,until=Math.max(0,Math.min(30,Number(req?.until)||0));
  if(!ids.length)return {error:"請勾選要進塔的桌寵"};
  if(ids.length>4)return {error:"試煉之塔最多 4 人"};
  if(!Number.isInteger(diff)||diff<0||diff>2)return {error:"難度不正確"};
  const infos=ids.map(id=>pets.get(id).teamInfo());
  const off=infos.filter(i=>i.status!=="ingame"||!i.name);if(off.length)return {error:"這幾隻還沒進遊戲："+off.map(i=>i.label).join("、")};
  const low=infos.filter(i=>(i.level||0)<TOWER_LEVELS[diff]);if(low.length)return {error:low.map(i=>i.name).join("、")+" 等級未達 Lv "+TOWER_LEVELS[diff]};
  const dead=infos.filter(i=>i.dead);if(dead.length)return {error:dead.map(i=>i.name).join("、")+" 倒下中，復活後再進"};
  if(infos.some(i=>i.breath?.inside||i.breath?.repeat))return {error:"請先結束龍息躲避戰"};
  if(infos.some(i=>i.treasure?.job))return {error:"請先停止自動藏寶圖"};
  const busy=infos.filter(i=>i.tower?.in||i.tower?.job);if(busy.length)return {error:busy.map(i=>i.name).join("、")+" 已經在試煉之塔（或準備中）"};
  const id=String(Date.now());
  if(ids.length===1){
    const r=await pets.get(ids[0]).towerCall("start",{id,role:"solo",diff,floor,until,size:1});
    return r?.error?{error:infos[0].name+"："+r.error}:{ok:true};
  }
  // 組隊：全部要在同一個遊戲隊伍，隊長是遊戲隊伍的隊長
  const party=infos[0].party,names=infos.map(i=>i.name);
  if(!party||!infos.every(i=>i.party&&i.party.leader===party.leader&&names.every(n=>i.party.members.includes(n))))return {error:"勾選的桌寵不在同一個遊戲隊伍：先用「組隊練功」把他們組成一隊"};
  if(party.members.length>4)return {error:"遊戲隊伍有 "+party.members.length+" 人，試煉之塔最多 4 人"};
  const leader=infos.find(i=>i.name===party.leader);
  if(!leader)return {error:"遊戲隊伍的隊長（"+party.leader+"）沒有勾選或不是桌寵"};
  if(party.members.length!==ids.length)return {error:"遊戲隊伍裡還有別人（"+party.members.filter(n=>!names.includes(n)).join("、")+"），要全隊一起勾選"};
  const started=[];
  for(const i of infos.filter(x=>x!==leader)){
    const r=await pets.get(i.accountId).towerCall("start",{id,role:"member",diff,floor,until,size:ids.length,leader:leader.name});
    if(r?.error){for(const s of started)pets.get(s).towerCall("stop");return {error:i.name+"："+r.error};}
    started.push(i.accountId);
  }
  const r=await pets.get(leader.accountId).towerCall("start",{id,role:"leader",diff,floor,until,size:ids.length});
  if(r?.error){for(const s of started)pets.get(s).towerCall("stop");return {error:leader.name+"："+r.error};}
  return {ok:true};
});
ipcMain.handle("tower:stop",async(e,ids)=>{
  if(!fromTower(e))return {error:"not allowed"};
  const list=(Array.isArray(ids)?ids:[]).filter(id=>pets.has(id));
  await Promise.all(list.map(id=>pets.get(id).towerCall("stop")));
  return {ok:true};
});
// 舊頁面不可再把多隻桌寵一起改成相同地點。
ipcMain.handle("team:solo",()=>({error:"請使用「自己練功」分頁，分別設定各隻桌寵"}));
ipcMain.handle("team:stop",(e,req)=>{
  if(!fromTeam(e,req))return {error:"組別已切換，請重新讀取"};
  const group=requestedGroup(req),slot=teamSlot(group);
  if(!slot.current)for(const id of teamIds(slot.draft))if(!teamConflict([id],group)&&pets.get(id)?.teamInfo().party)pets.get(id).setTeam(null,true);
  stopTeam(group);sendTeamStatus();return {};
});

// ── 物品欄與指定交易（ui/inv.html）：看每隻角色的背包、身上裝備；選物品＋金幣交給另一隻 ──
// 給的桌寵回主城（tradeGive），主程式把它的房號轉給收的桌寵（tradeTake 用房號進同一間、走過去），
// 兩邊用遊戲自己的交易（邀請、放物品、雙方 OK）。收的一方只在物品件數、金幣跟指定的一樣時才按 OK。只放記憶體。
let invWin, invTimer, currentTrade = null, tradeSeq = 0;
const tradeLog = []; // 最近的交易結果（最多 20 筆）
// ── 自動販售：「全部桌寵」的規則（sell-global.json）、遊戲送來的道具分類清單（item-catalog.json，下拉選單用） ──
const globalSellFile = () => path.join(app.getPath("userData"), "sell-global.json");
const catalogFile = () => path.join(app.getPath("userData"), "item-catalog.json");
let sellGlobalCache, catalogCache;
function sellGlobal() {
  if (!sellGlobalCache) { try { sellGlobalCache = sellRules.cleanGlobal(JSON.parse(fs.readFileSync(globalSellFile(), "utf8"))); } catch { sellGlobalCache = sellRules.cleanGlobal({}); } }
  return sellGlobalCache;
}
function setSellGlobal(g) {
  sellGlobalCache = sellRules.cleanGlobal(g);
  try { fs.writeFileSync(globalSellFile(), JSON.stringify(sellGlobalCache, null, 1)); } catch {}
  for (const p of pets.values()) p.setSellGlobal(sellGlobalCache);
}
function catalog() {
  if (catalogCache === undefined) { try { catalogCache = JSON.parse(fs.readFileSync(catalogFile(), "utf8")); } catch { catalogCache = null; } }
  return catalogCache;
}
ipcMain.on("game:catalog", (e, c) => {
  if (!owner(e) || !c || !Array.isArray(c.items) || c.items.length > 5000) return;
  const items = c.items.filter((r) => Array.isArray(r) && (r.length === 4 || r.length === 5) && Number.isInteger(r[0]) && typeof r[1] === "string" && typeof r[2] === "string" && typeof r[3] === "string")
    .map((r) => [r[0], r[1].slice(0, 40), r[2].slice(0, 20), r[3].slice(0, 30), r[4] ? 1 : 0]); // r[4]＝獨特（1.1.21）
  const cats = Object.fromEntries(Object.entries(c.cats || {}).filter(([k, v]) => sellRules.SELL_CATS.includes(k) && typeof v === "string").map(([k, v]) => [k, v.slice(0, 10)]));
  catalogCache = { cats, items, at: Date.now() };
  try { fs.writeFileSync(catalogFile(), JSON.stringify(catalogCache)); } catch {}
});
function invStatus() {
  return { pets: [...pets.values()].map((p) => p.invInfo()), trade: currentTrade, history: tradeLog, sellGlobal: sellGlobal() };
}
function sendInvStatus() {
  if (invWin && !invWin.isDestroyed()) invWin.webContents.send("inv:status", invStatus());
}
function openInv() {
  if (invWin && !invWin.isDestroyed()) { invWin.show(); invWin.focus(); return; }
  invWin = new BrowserWindow({
    width: 980, height: 780, title: "物品欄與交易", autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "inv-preload.js") },
  });
  invWin.loadFile(path.join(__dirname, "ui", "inv.html"));
  invTimer = setInterval(() => { if (invWin && !invWin.isDestroyed() && !currentTrade) sendInvStatus(); }, 3000);
  invWin.on("closed", () => { invWin = undefined; clearInterval(invTimer); invTimer = undefined; });
}
const fromInv = (e) => invWin && !invWin.isDestroyed() && e.sender === invWin.webContents;
function endTrade(result, text) {
  if (!currentTrade) return;
  const t = currentTrade;
  currentTrade = null;
  clearInterval(tradeTimer); tradeTimer = undefined;
  for (const id of [t.fromId, t.toId]) pets.get(id)?.setTrade(null);
  tradeLog.unshift({ at: Date.now(), from: t.fromName, to: t.toName, items: t.items.map((i) => i.label), gold: t.gold, result, text });
  tradeLog.splice(20);
  sendInvStatus();
}
// 交易進行中：把給的那隻的房號轉給收的那隻；兩邊都做完（或有一邊失敗）就結束
// 計時器只在交易中開著（endTrade 會關），物品欄視窗的更新也只在視窗開著時跑：桌寵全關後不留計時器
let tradeTimer;
function startTradeWatch() { if (!tradeTimer) tradeTimer = setInterval(tradeWatch, 1000); }
function tradeWatch() {
  if (!currentTrade) { clearInterval(tradeTimer); tradeTimer = undefined; return; }
  const t = currentTrade, giver = pets.get(t.fromId), taker = pets.get(t.toId);
  if (!giver || !taker) return endTrade("error", "有一隻桌寵關掉了");
  const g = giver.invInfo().trade, r = taker.invInfo().trade;
  const gs = g?.id === t.id ? g : null, rs = r?.id === t.id ? r : null;
  if (gs?.meet?.mapId && JSON.stringify(t.meet) !== JSON.stringify(gs.meet)) { t.meet = gs.meet; taker.setTrade({ ...t.takeJob, meet: gs.meet }); }
  // 收的一方在主城走到旁邊、準備好了，才叫給的一方發邀請
  if (rs?.ready && !t.ready) { t.ready = true; giver.setTrade({ ...t.giveJob, ready: true }); }
  if (gs?.error || rs?.error) return endTrade("error", (gs?.error && gs.step) || rs.step);
  if (gs?.ok && rs?.ok) return endTrade("ok", "交易成功");
  if (Date.now() - t.startedAt > 10 * 60 * 1000) return endTrade("error", "超過 10 分鐘沒有完成，已取消");
  sendInvStatus();
}
ipcMain.handle("inv:get", (e) => (fromInv(e) ? invStatus() : null));
ipcMain.handle("inv:warehouse",async(e,req)=>{
  if(!fromInv(e))return {error:"not allowed"};
  const pet=pets.get(req?.petId);
  if(!pet||pet.info().status!=="ingame")return {ready:false,error:"這隻桌寵尚未進入遊戲"};
  if(!["get","move"].includes(req?.method)||!["personal","guild"].includes(req?.kind))return {error:"不允許的倉庫操作"};
  if(req.method==="move"&&currentTrade&&[currentTrade.fromId,currentTrade.toId].includes(req.petId))return {error:"這隻桌寵正在交易，請先完成交易"};
  const result=await pet.warehouseCall(req.method,{kind:req.kind,action:req.action,slot:req.slot,n:req.n,sig:req.sig,characterId:req.characterId,guildId:req.guildId});
  if(pets.get(req.petId)!==pet)return {error:"這隻桌寵已關閉"};
  sendInvStatus();return result;
});
// 物品欄的遊戲圖示：內容都是遊戲自己畫好的 HTML（見 game-hook.js）
const itemsPet = (e, id) => (fromInv(e) ? pets.get(id ?? null) : null);
ipcMain.handle("inv:slots", (e, id, list) => itemsPet(e, id)?.itemsCall("slots", Array.isArray(list) ? list.filter((x) => typeof x === "string").slice(0, 120) : []) ?? { error: "找不到這隻桌寵" });
ipcMain.handle("inv:hover", (e, id, sig, where) => itemsPet(e, id)?.itemsCall("hover", String(sig).slice(0, 600), String(where || "").slice(0, 10)) ?? { error: "找不到這隻桌寵" });
ipcMain.handle("inv:figure", (e, id) => itemsPet(e, id)?.itemsCall("figure") ?? { error: "找不到這隻桌寵" });
ipcMain.handle("inv:style", (e, id) => itemsPet(e, id)?.itemsCall("style") ?? { error: "找不到這隻桌寵" });
ipcMain.handle("inv:catalog", (e) => (fromInv(e) ? catalog() : null));
// 改販售設定：scope "global"＝全部桌寵；其他＝那隻桌寵的 accountId（"null" 是沒有帳號的那隻）
ipcMain.handle("inv:sell-set", (e, scope, cfg) => {
  if (!fromInv(e)) return { error: "not allowed" };
  if (scope === "global") setSellGlobal(cfg);
  else { const p = pets.get(scope === "null" ? null : scope); if (!p) return { error: "找不到這隻桌寵" }; p.setSell(cfg); }
  sendInvStatus();
  return {};
});
ipcMain.handle("inv:trade", (e, req) => {
  if (!fromInv(e)) return { error: "not allowed" };
  if (currentTrade) return { error: "已經有一筆交易在進行，先等它完成或取消" };
  const giver = pets.get(req?.fromId ?? null), taker = pets.get(req?.toId ?? null);
  if (!giver || !taker || giver === taker) return { error: "請選要交給哪一隻桌寵" };
  const G = giver.invInfo(), T = taker.invInfo();
  for (const p of [G, T]) {
    if (p.status !== "ingame" || !p.name) return { error: `${p.label} 還沒進到遊戲` };
    if ((p.level || 0) < 25) return { error: `${p.name} 等級未滿 25，遊戲不能交易` };
  }
  const bag = G.inv?.bag || [];
  const items = (Array.isArray(req.items) ? req.items : []).map((it) => bag.find((b) => b && b.slot === it.slot && b.sig === it.sig)).filter(Boolean);
  if (items.length !== (req.items || []).length) return { error: "有選的物品已經不在背包裡了，請重新選" };
  if (items.length > 20) return { error: "一次最多交易 20 格物品" };
  const gold = Math.max(0, Math.floor(Number(req.gold) || 0));
  if (gold > (G.inv?.gold || 0)) return { error: `${G.name} 的金幣不夠` };
  if (!items.length && !gold) return { error: "請選物品或填金幣" };
  const id = `t${Date.now()}-${++tradeSeq}`;
  const giveJob = { id, role: "give", to: T.name, items: items.map((i) => ({ slot: i.slot, sig: i.sig, name: i.name })), gold };
  const takeJob = { id, role: "take", from: G.name, count: items.length, gold, meet: null };
  currentTrade = { id, fromId: req.fromId ?? null, toId: req.toId ?? null, fromName: G.name, toName: T.name, gold, startedAt: Date.now(), takeJob, giveJob,
    items: items.map((i) => ({ ...i, label: `${i.name}${i.n > 1 ? ` ×${i.n}` : ""}` })) };
  giver.setTrade(giveJob);
  taker.setTrade(takeJob);
  startTradeWatch();
  sendInvStatus();
  return {};
});
ipcMain.handle("inv:cancel", (e) => { if (!fromInv(e)) return { error: "not allowed" }; endTrade("canceled", "手動取消"); return {}; });

// 公會操作只接受整合設定視窗，對象限目前開啟的桌寵。
const fromGuild = e => isTraining(e.sender) && trainingTab === "guild";
ipcMain.handle("guild:get",async e=>{
  if(!fromGuild(e))return {error:"not allowed"};
  const rows=await Promise.all([...pets.values()].map(async p=>{
    const details=p.info().status==="ingame"?await p.guildCall("get"):{ready:false};
    return {...details,...p.info()};
  }));
  return {pets:rows,targetId:trainingTarget};
});
ipcMain.handle("guild:invite",async(e,req)=>{
  if(!fromGuild(e))return {error:"not allowed"};
  const from=pets.get(req?.fromId),to=pets.get(req?.toId);
  if(!from||!to||from===to)return {error:"請選擇兩隻不同的桌寵"};
  const a=from.info(),b=to.info();
  if(a.status!=="ingame"||b.status!=="ingame"||!b.character)return {error:"兩隻桌寵都必須先進入遊戲"};
  const result=await from.guildCall("invite",b.character);
  if(result?.sent)await guildAuto.tick();
  return result;
});
ipcMain.handle("guild:answer",async(e,req)=>{
  if(!fromGuild(e))return {error:"not allowed"};
  const p=pets.get(req?.petId);
  if(!p||p.info().status!=="ingame"||typeof req.accept!=="boolean")return {error:"桌寵已關閉或尚未進入遊戲"};
  return p.guildCall("answer",{invite:req.invite,accept:req.accept});
});

// 設定頁可在同一視窗切換已開啟桌寵；其餘 IPC 仍只影響自己的帳號。
const settingsRouter = require("./settings-router")({ pets, owner: e => {
  if(isTraining(e.sender)&&["auto","idle"].includes(trainingTab))return {accountId:trainingTarget,settingsKind:()=>trainingTab};
  return owner(e);
} });
ipcMain.handle("settings:context", e => settingsRouter.context(e.sender));
ipcMain.handle("settings:select", (e,id) => {
  const result=settingsRouter.select(e.sender,id);
  if(!result?.error&&isTraining(e.sender))trainingTarget=id;
  return result;
});
ipcMain.handle("settings:call", (e,request) => settingsRouter.call(e.sender,request));

// 依來源視窗路由，遊戲和桌寵的訊息只能影響自己的帳號。
for (const name of ["game:state", "game:auto-log", "game:chat", "game:pending-storage", "game:saved-prefs", "game:pick-char", "game:prefs", "auto:set", "pet:interactive", "pet:toggle-game", "pet:menu"]) {
  ipcMain.on(name, (e, ...args) => {
    const p = owner(e);
    if (!p) { if (name === "game:pending-storage" || name === "game:saved-prefs" || name === "game:pick-char") e.returnValue = null; return; }
    if (name === "pet:menu" || name === "pet:toggle-game") selected = p.accountId;
    const before=name==="game:state"?p.teamInfo():null;
    p.events.get(name)?.(e, ...args);
    if(before){const after=p.teamInfo();if(["status","mapId","mapName","town","dead"].some(k=>before[k]!==after[k]))sendTeamStatus();}
  });
}
for (const name of ["game:harvest-save", "auto:get", "codex:char", "codex:set-target", "codex:open-team", "life:get", "life:set", "life:save", "life:buyTool", "dismantle:get", "dismantle:set", "dismantle:run", "chat:get", "chat:send","chat:extras", "chat:red-packets", "chat:emote", "chat:say", "chat:item", "chat:detail", "chat:style", "chat:act", "chat:close-detail", "idle:get", "idle:set", "idle:share", "pet:asset", "pet:art", "pet:pointer"]) {
  ipcMain.handle(name, (e, ...args) => owner(e)?.handlers.get(name)?.(e, ...args));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", openAccounts);
  app.whenReady().then(() => {
    vpn.cleanupStale(); // 上次沒正常關留下的 VPN 轉接
    countStartup();
    accounts.load();
    loadTeam();
    let roster;
    try { roster = JSON.parse(fs.readFileSync(rosterFile(), "utf8")); } catch {}
    if (!Array.isArray(roster)) {
      let old;
      try { old = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "pet-settings.json"), "utf8")); } catch {}
      roster = [old?.account && accounts.find(old.account) ? old.account : null];
      if (old && roster[0]) {
        const dest = path.join(app.getPath("userData"), `pet-settings-${roster[0]}.json`);
        if (!fs.existsSync(dest)) fs.writeFileSync(dest, JSON.stringify(old));
      }
    }
    // 重開桌寵：上次關掉時開著的桌寵全部開回來（使用者 2026-12-08：重開要三隻都接上，不要只開一隻）。
    // 上次沒有開著的（第一次用、或全部關掉才結束）才照舊只開帳號清單的第一個帳號。
    const last = [...new Set(roster)].filter(id => id === null ? !accounts.all().length : accounts.find(id));
    const main = accounts.all()[0]?.id;
    const open = last.length ? last : [main ?? [...new Set(roster)].find(id => id === null || accounts.find(id))].filter(id => id !== undefined);
    for (const id of open) { try { openPet(id, true); } catch (e) { console.error("openPet", id, e.message); } }
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "build", "icon.png")).resize({ width: 16, height: 16 }));
    const trayMenu = () => Menu.buildFromTemplate([
      ...managerList(), { type: "separator" },
      ...[...pets.values()].map(p => ({ label: p.info().label, submenu: p.menu() })),
      { type: "separator" }, { label: "結束全部桌寵", click: () => app.quit() },
    ]);
    tray.on("click", openAccounts);
    tray.on("right-click", () => tray.popUpContextMenu(trayMenu()));
    globalShortcut.register("Control+Alt+R", () => activePet()?.toggleGame());
    globalShortcut.register("Control+Alt+P", () => activePet()?.focusMode());
    changed();
    if (shell) {
      // 更新的消息由目前選到的那隻桌寵講
      shell.updates.start({ say: (text) => activePet()?.say(text) });
      // 啟動 20 秒還好好的：告訴外殼這一份內容能跑（新下載的版本才不會被當成壞的退回去）
      setTimeout(() => { if (!quitting) shell.markHealthy(); }, 20000);
    }
    if (!pets.size || process.argv.includes("--accounts")) openAccounts();
    if (process.argv.includes("--show-game")) activePet()?.toggleGame();
    if (process.argv.includes("--open-auto")) activePet()?.openAutoSettings();
    if (process.argv.includes("--open-idle")) activePet()?.openIdleSettings();
    if (process.argv.includes("--login")) activePet()?.login();
    if (process.argv.includes("--snap")) {
      let capturing = false;
      snapTimer = setInterval(async () => {
        if (capturing || quitting) return;
        capturing = true;
        try {
          const dir = app.getPath("userData");
          let first = true;
          for (const p of pets.values()) {
            await p.snapshot(dir, `-${p.accountId || "legacy"}`);
            if (first) { await p.snapshot(dir); first = false; }
          }
          if (accountsWin) fs.writeFileSync(path.join(dir, "snap-accounts.png"), (await accountsWin.webContents.capturePage()).toPNG());
        } catch (err) { console.error("snap", err.message); }
        finally { capturing = false; }
      }, 10000);
    }
  });
}
app.on("before-quit", () => { quitting = true; clearInterval(snapTimer); clearInterval(petCheckTimer); clearInterval(guildAcceptTimer); clearInterval(guideTimer); clearInterval(teamRelayTimer); clearInterval(teamResumeTimer); for (const p of pets.values()) p.dispose(); vpn.stopAll(); });
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => {});
