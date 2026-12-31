"use strict";
const $ = (id) => document.getElementById(id);
const api = window.accountsApi;

function msg(text, cls = "") {
  $("msg").className = cls;
  $("msg").textContent = text;
}

const statusText = { connecting: "連線中…", login: "尚未登入", ingame: "已登入", kicked: "被踢下線", expired: "登入過期", closed: "已斷線" };
async function act(request) {
  try {
    const result = await request;
    if (result.accounts) render(result);
    if (result.error) msg(result.error, "warn");
  } catch { msg("操作未完成，請再試一次", "warn"); }
}
function button(text, cls, fn, disabled = false) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = text; b.className = cls; b.disabled = disabled;
  b.addEventListener("click", fn);
  return b;
}
/** 隱藏／顯示桌寵（背景照跑）；最後一隻看得到的不能隱藏。 */
function visibleButton(pet, pets) {
  const last = !pet.hidden && pets.filter((p) => !p.hidden).length <= 1;
  const b = button(pet.hidden ? "顯示" : "隱藏", pet.hidden ? "show" : "", () => act(api.setVisible(pet.accountId, pet.hidden)), last);
  b.classList.add("vis");
  b.title = last ? "至少要留一隻桌寵顯示" : pet.hidden ? "把桌面上的娃娃顯示出來" : "把桌面上的娃娃藏起來，遊戲照常在背景掛機";
  return b;
}
/** VPN 按鈕兼開關（使用者 2026-12-06）：灰色「VPN：關」→ 按下打開（藍色顯示位置）並帶到下面的設定區；
 *  藍色 → 按下關掉（改走電腦原本的網路，設定保留）。還沒設定過的帳號按下只開設定區，存好才算開。 */
function netButton(a, open) {
  const on = !!a.vpn && !a.netOff;
  const where = a.netMode === "iface" ? a.vpn : `VPN：${a.vpn}`;
  const b = button(on ? `${where}（開）` : "VPN：關", `vpn${on ? " on" : ""}`, async () => {
    if (!a.vpn) return vpnEdit(a);
    b.disabled = true;
    const r = await api.netOn(a.id, !on).catch(() => ({ error: "操作未完成，請再試一次" }));
    if (r.accounts) render(r);
    if (r.error) return msg(r.error, "warn");
    const now = r.accounts?.find((x) => x.id === a.id) || a;
    const note = open ? "\n這隻桌寵開著：按「關閉桌寵」再「開啟桌寵」後才會換。" : "";
    if (on) {
      if (vpnAcct?.id === a.id) { $("vpn-form").hidden = true; vpnAcct = null; }
      msg(`「${a.label || a.username}」VPN 已關，改走電腦原本的網路（設定有留著）。${note}`, "ok");
    } else {
      vpnEdit(now);
      vpnMsg(`已打開，這隻走 ${a.vpn}。要換位置就在這裡改。${note}`, "ok");
    }
  });
  b.title = !a.vpn ? "還沒設定：按這裡設定 VPN 或指定網卡（多開時用）" : on ? "開著：這隻走這條連線。按一下關掉，改走電腦原本的網路（設定會留著）" : "關著：這隻走電腦原本的網路。按一下打開，並帶到設定區";
  return b;
}
function render(data) {
  lastData = data;
  const { accounts, pets = [] } = data;
  $("pet-count").textContent = `（已開啟 ${pets.length} 隻）`;
  const legacy = pets.find(p => p.accountId === null);
  $("legacy").replaceChildren();
  if (legacy) {
    const row = document.createElement("div"); row.className = "acct";
    const text = document.createElement("span"); text.className = "who";
    text.textContent = `舊版登入・${legacy.character || statusText[legacy.status] || legacy.status}`;
    row.append(text, visibleButton(legacy, pets), button("顯示遊戲", "", () => act(api.showGame(null))), button("關閉桌寵", "", () => act(api.close(null))));
    $("legacy").append(row);
  }
  const list = $("list");
  if (!accounts.length) {
    list.innerHTML = `<div class="hint">還沒有記住任何帳號，在下面新增。</div>`;
    return;
  }
  list.replaceChildren(...accounts.flatMap((a) => {
    const pet = pets.find(p => p.accountId === a.id);
    const row = document.createElement("div");
    row.className = `acct${pet ? " current" : ""}`;
    const who = document.createElement("div");
    who.className = "who";
    const name = document.createElement("b");
    name.textContent = a.label || a.username;
    name.className = `pick-name${pickOpen === a.id ? " open" : ""}`;
    name.title = "點一下選要開哪個角色";
    name.addEventListener("click", () => { pickOpen = pickOpen === a.id ? null : a.id; render(lastData); });
    const small = document.createElement("small");
    small.textContent = `${a.label ? `${a.username}・` : ""}${a.hasPassword ? "已存密碼" : "沒存密碼"}`;
    const line = document.createElement("div");
    line.append(name);
    if (pet) line.append(visibleButton(pet, pets));
    who.append(line, small);
    const state = document.createElement("small");
    state.textContent = pet ? `${pet.loggingIn ? "Chrome 登入中・" : ""}${statusText[pet.status] || pet.status}${pet.character ? `・Lv.${pet.level ?? "?"} ${pet.character}` : ""}${pet.hidden ? "・桌寵已隱藏（背景運行）" : ""}` : "桌寵未開啟";
    who.append(state);
    const btn = button;
    row.append(who);
    if (pet) {
      row.append(btn(pet.loggingIn ? "登入好了" : "重新登入", "main", () => act(pet.loggingIn ? api.finishLogin(a.id) : api.login(a.id))));
      row.append(btn("遊戲", "", () => act(api.showGame(a.id))));
      row.append(btn("關閉桌寵", "", () => act(api.close(a.id))));
    } else row.append(btn("開啟桌寵", "main", () => act(api.use(a.id))));
    row.append(netButton(a, !!pet));
    row.append(btn("修改", "", () => edit(a)));
    row.append(btn("刪除", "danger", async () => {
      if (!confirm(`確定刪除「${a.label || a.username}」？（只刪桌寵記住的帳號密碼，不會動到遊戲帳號）`)) return;
      await act(api.remove(a.id));
    }));
    return pickOpen === a.id ? [row, charSlots(a, pet)] : [row];
  }));
}

// ── 選角色（點帳號名稱打開）：最多 4 格，跟遊戲選角畫面一樣；角色資料是登入時記下來的 ──
const CLASS_NAME = { warrior: "戰士", rogue: "盜賊", archer: "弓箭手", mage: "法師", priest: "祭司" };
const SLOTS = 4;
let pickOpen = null, lastData = { accounts: [], pets: [] };
function charSlots(a, pet) {
  const box = document.createElement("div");
  box.className = "slots";
  const now = pet?.status === "ingame" ? a.roster.find((c) => c.name === pet.character)?.id || a.cur : a.cur;
  const head = document.createElement("div");
  head.className = "hint";
  head.textContent = a.roster.length
    ? `選要開哪個角色${pet ? "（桌寵開著會馬上換）" : "（下次開啟桌寵時用這個）"}：`
    : "還沒記到這個帳號的角色：開啟桌寵登入一次，就會記住每一格的角色。";
  box.append(head);
  const grid = document.createElement("div");
  grid.className = "slot-grid";
  for (let i = 0; i < SLOTS; i++) {
    const c = a.roster[i];
    const b = document.createElement("button");
    b.type = "button";
    if (!c) {
      b.className = "slot empty"; b.disabled = true;
      b.innerHTML = `<span class="no">${i + 1}／${SLOTS}</span><span class="nm">空的角色格</span><span class="sub">在遊戲裡建立後會出現</span>`;
    } else {
      const cur = c.id === now, want = c.id === a.pick;
      b.className = `slot${cur ? " cur" : ""}${want ? " want" : ""}`;
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = c.name;
      const sub = document.createElement("span"); sub.className = "sub";
      sub.textContent = `Lv ${c.lv}・${CLASS_NAME[c.cls] || c.cls}${c.ds > 0 ? `・${c.ds} 轉` : ""}`;
      const tag = document.createElement("span"); tag.className = "no";
      tag.textContent = cur ? "目前" : want ? "下次開這隻" : `${i + 1}／${SLOTS}`;
      b.append(tag, nm, sub);
      b.title = cur ? "現在就是這個角色" : `改開「${c.name}」`;
      b.addEventListener("click", async () => {
        if (cur && !a.pick) return;
        grid.querySelectorAll("button").forEach((x) => (x.disabled = true));
        msg(pet ? `換成「${c.name}」中…（先回選角畫面再按開始，約 10 秒）` : "");
        let r;
        try { r = await api.pickChar(a.id, cur ? "" : c.id); } catch { r = { error: "操作未完成，請再試一次" }; }
        if (r.accounts) render(r);
        if (r.error) return msg(`換角色沒有完成：${r.error}`, "warn");
        msg(cur ? `「${a.label || a.username}」照原本的角色開。` : r.ok || r.already ? `「${a.label || a.username}」已換成「${c.name}」。` : `「${a.label || a.username}」下次開啟（或登入）時會用「${c.name}」。`, "ok");
      });
    }
    grid.append(b);
  }
  box.append(grid);
  return box;
}

function edit(a) {
  $("form-title").textContent = a ? `修改「${a.label || a.username}」` : "新增帳號";
  $("f-id").value = a?.id ?? "";
  $("f-user").value = a?.username ?? "";
  $("f-label").value = a?.label ?? "";
  $("f-pass").value = "";
  $("f-pass").placeholder = a?.hasPassword ? "不改密碼就留空" : "";
  $("f-cancel").hidden = !a;
  msg("");
}

$("f-cancel").addEventListener("click", () => edit(null));
$("f-save").addEventListener("click", async () => {
  const r = await api.save({ id: $("f-id").value || undefined, username: $("f-user").value, password: $("f-pass").value, label: $("f-label").value });
  if (r.error) return msg(r.error, "warn");
  render(r);
  edit(null);
  msg(`已儲存「${r.account.label || r.account.username}」${r.account.hasPassword ? "" : "（沒存密碼）"}`, "ok");
});

// ── VPN ──
let vpnAcct = null;
function vpnMsg(text, cls = "") { $("vpn-msg").className = cls; $("vpn-msg").textContent = text; }
const confHint = $("vpn-conf").placeholder;
const ifaceMode = () => $("mode-iface").checked;
function showMode() {
  $("iface-box").hidden = !ifaceMode();
  $("conf-box").hidden = ifaceMode();
  $("vpn-pick").hidden = ifaceMode();
}
let ifaceLoad = 0;
async function loadIfaces(keep) {
  const sel = $("iface-sel");
  const want = keep ?? sel.value;
  const token = ++ifaceLoad;
  const wait = document.createElement("option");
  wait.value = want || "";
  wait.textContent = "查詢各網路的對外 IP 中…";
  sel.replaceChildren(wait);
  sel.disabled = $("iface-refresh").disabled = true;
  let r;
  try { r = await api.netList(); } finally { if (token === ifaceLoad) sel.disabled = $("iface-refresh").disabled = false; }
  if (token !== ifaceLoad) return;
  const list = r.interfaces || [];
  sel.replaceChildren(...list.map((n) => {
    const o = document.createElement("option");
    o.value = n.name;
    o.textContent = !n.ip ? `${n.name}：連不上網路，不能用`
      : n.ip === r.home ? `${n.name}：對外 IP ${n.ip}（跟家裡網路相同，選了不會分開）`
      : `${n.name}：對外 IP ${n.ip}`;
    return o;
  }));
  if (want && !list.some((n) => n.name === want)) {
    const o = document.createElement("option");
    o.value = want;
    o.textContent = `${want}（目前沒接上）`;
    sel.prepend(o);
  }
  if (!sel.options.length) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "找不到網卡";
    sel.append(o);
  }
  if (want) sel.value = want;
}
function vpnEdit(a) {
  vpnAcct = a;
  $("vpn-form").hidden = false;
  $("vpn-title").textContent = `「${a.label || a.username}」的連線${a.vpn ? `（目前：${a.vpn}${a.netOff ? "，已關閉" : ""}）` : "（還沒設定）"}`;
  $("vpn-conf").value = "";
  $("vpn-conf").placeholder = a.netMode === "vpn" ? "已存好設定檔（不顯示金鑰）。要換位置就貼上新的設定檔再儲存。" : confHint;
  $(a.netMode === "iface" ? "mode-iface" : "mode-vpn").checked = true;
  showMode();
  loadIfaces(a.netIf || "");
  $("vpn-remove").hidden = !a.vpn;
  $("vpn-test").hidden = !a.vpn;
  vpnMsg("");
  $("vpn-form").scrollIntoView({ behavior: "smooth" });
}
$("mode-vpn").addEventListener("change", showMode);
$("mode-iface").addEventListener("change", showMode);
$("iface-refresh").addEventListener("click", () => loadIfaces());
const afterChange = (r) => r.reopen ? "\n這隻桌寵開著：按「關閉桌寵」再「開啟桌寵」後才會換成新的連線。" : "";
$("vpn-guide").addEventListener("click", () => api.vpnGuide());
$("vpn-close").addEventListener("click", () => { $("vpn-form").hidden = true; vpnAcct = null; });
$("vpn-pick").addEventListener("click", () => $("vpn-file").click());
$("vpn-file").addEventListener("change", async () => {
  const f = $("vpn-file").files[0];
  if (f) $("vpn-conf").value = (await f.text()).slice(0, 4000);
  $("vpn-file").value = "";
});
$("vpn-save").addEventListener("click", async () => {
  if (!vpnAcct) return;
  let r;
  if (ifaceMode()) {
    const iface = $("iface-sel").value;
    if (!iface) return vpnMsg("請先選一張網卡（手機要先開 USB 網路共用，再按重新整理）", "warn");
    r = await api.netSave(vpnAcct.id, iface);
  } else {
    const conf = $("vpn-conf").value.trim();
    if (!conf) return vpnMsg("請先貼上設定檔或選擇檔案", "warn");
    r = await api.vpnSave(vpnAcct.id, conf);
  }
  if (r.error) return vpnMsg(r.error, "warn");
  render(r);
  $("vpn-conf").value = "";
  const a = r.accounts.find((x) => x.id === vpnAcct.id);
  if (a) vpnEdit(a);
  vpnMsg(`已儲存（${r.saved}）。可以按「測試連線」確認對外 IP。${r.warn ? `\n⚠ ${r.warn}` : ""}${afterChange(r)}`, r.warn ? "warn" : "ok");
});
$("vpn-remove").addEventListener("click", async () => {
  if (!vpnAcct || !confirm(`移除「${vpnAcct.label || vpnAcct.username}」的連線設定？之後這隻會用電腦原本的網路。`)) return;
  const r = await api.vpnRemove(vpnAcct.id);
  if (r.error) return vpnMsg(r.error, "warn");
  render(r);
  const a = r.accounts.find((x) => x.id === vpnAcct.id);
  if (a) vpnEdit(a);
  vpnMsg(`已移除連線設定。${afterChange(r)}`, "ok");
});
$("vpn-test").addEventListener("click", async () => {
  if (!vpnAcct) return;
  $("vpn-test").disabled = true;
  vpnMsg("連線測試中…");
  try {
    const r = await api.vpnTest(vpnAcct.id);
    if (r.error) vpnMsg(r.error, "warn");
    else if (r.home && r.home === r.ip) vpnMsg(`連得上，但對外 IP ${r.ip} 跟電腦預設網路一樣，等於沒分開。\n${vpnAcct.netMode === "iface" ? "可能是電腦整台都改走這張網卡了：請照教學調高這張網卡的「介面計量」，讓家裡網路當預設。" : "請換一個 VPN 位置。"}`, "warn");
    else vpnMsg(`連得上：${r.place}，對外 IP ${r.ip}${r.home ? `（電腦預設網路是 ${r.home}）` : ""}`, "ok");
  } finally { $("vpn-test").disabled = false; }
});
api.onVpnStatus((t) => vpnMsg(t));

api.onChanged(render);
api.list().then(render);
