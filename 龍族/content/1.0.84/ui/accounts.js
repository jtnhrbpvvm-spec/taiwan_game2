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
function render({ accounts, pets = [] }) {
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
  list.replaceChildren(...accounts.map((a) => {
    const pet = pets.find(p => p.accountId === a.id);
    const row = document.createElement("div");
    row.className = `acct${pet ? " current" : ""}`;
    const who = document.createElement("div");
    who.className = "who";
    const name = document.createElement("b");
    name.textContent = a.label || a.username;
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
    const vb = btn(a.vpn ? (a.netMode === "iface" ? a.vpn : `VPN：${a.vpn}`) : "VPN／網卡", `vpn${a.vpn ? " on" : ""}`, () => vpnEdit(a));
    vb.title = a.vpn ? "這個帳號走指定的連線，按這裡修改或移除" : "替這個帳號設定 VPN 或指定網卡（多開時用）";
    row.append(vb);
    row.append(btn("修改", "", () => edit(a)));
    row.append(btn("刪除", "danger", async () => {
      if (!confirm(`確定刪除「${a.label || a.username}」？（只刪桌寵記住的帳號密碼，不會動到遊戲帳號）`)) return;
      await act(api.remove(a.id));
    }));
    return row;
  }));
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
  $("vpn-title").textContent = `「${a.label || a.username}」的連線${a.vpn ? `（目前：${a.vpn}）` : "（還沒設定）"}`;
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
