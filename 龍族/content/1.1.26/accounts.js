// 帳號檔：%APPDATA%\龍族桌寵\accounts.json
// 每個帳號：{ id, username, label, passEnc }。密碼用 Windows 內建加密（Electron safeStorage／DPAPI）存成 passEnc，
// 只有這台電腦、這個 Windows 使用者解得開；換電腦或換使用者後要重新輸入。密碼不寫進紀錄檔、不送到網路上，
// 只在登入時交給 tools/fill-login.ps1 填進 Chrome（從標準輸入傳，不放在命令列）。
"use strict";
const { app, safeStorage } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");

const file = () => path.join(app.getPath("userData"), "accounts.json");
let list = [];

// 從 Claude 啟動時，Windows 可能把 AppData 導向套件的 LocalCache。
// 直接雙擊啟動改用一般 AppData；只在新位置完全沒有帳號檔時接回舊檔。
function migrateAccounts() {
  if (fs.existsSync(file())) return;
  const appData = path.join(os.homedir(), "AppData");
  const candidates = [path.join(appData, "Roaming", "龍族桌寵", "accounts.json")];
  const packages = path.join(appData, "Local", "Packages");
  try {
    for (const entry of fs.readdirSync(packages, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("Claude_")) {
        candidates.push(path.join(packages, entry.name, "LocalCache", "Roaming", "龍族桌寵", "accounts.json"));
      }
    }
  } catch {}
  for (const candidate of candidates) {
    if (path.resolve(candidate) === path.resolve(file())) continue;
    let raw;
    try { raw = JSON.parse(fs.readFileSync(candidate, "utf8")); } catch { continue; }
    if (!Array.isArray(raw) || !raw.length || !raw.every(a => a && typeof a.id === "string" && typeof a.username === "string")) continue;
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    if (raw.some(a => a.passEnc) && fs.existsSync(path.join(path.dirname(candidate), "Local State"))) {
      // safeStorage 的金鑰也跟著設定檔：先在隔離背景程序讀舊金鑰，
      // 再用目前金鑰加密，不能只搬 passEnc，亦不能覆寫目前的 Local State。
      const helper = path.join(__dirname, "tools", "legacy-account-crypto.cjs").replace("app.asar", "app.asar.unpacked");
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const converted = spawnSync(process.execPath, ["--no-sandbox", "--disable-gpu", helper, `--legacy-profile=${path.dirname(candidate)}`], {
        env, encoding: "utf8", windowsHide: true, timeout: 20000,
      });
      if (converted.status !== 0) throw new Error("舊帳號密碼搬移未完成，原始資料仍保留");
      raw = JSON.parse(converted.stdout).map(({ password, ...a }) => ({
        ...a, ...(password ? { passEnc: safeStorage.encryptString(password).toString("base64") } : {}),
      }));
      fs.writeFileSync(file(), JSON.stringify(raw, null, 1), { flag: "wx" });
    } else fs.copyFileSync(candidate, file(), fs.constants.COPYFILE_EXCL);
    return;
  }
}

function load() {
  migrateAccounts();
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8"));
    list = Array.isArray(raw) ? raw.filter((a) => a && typeof a.id === "string" && typeof a.username === "string") : [];
  } catch {
    list = [];
  }
}
function save() {
  fs.writeFileSync(file(), JSON.stringify(list, null, 1));
}

const pub = (a) => ({ id: a.id, username: a.username, label: a.label || "", hasPassword: !!a.passEnc, vpn: a.vpnEnc ? a.vpnPlace || "VPN" : a.netIf ? `網卡：${a.netIf}` : "", netMode: a.vpnEnc ? "vpn" : a.netIf ? "iface" : "", netIf: a.netIf || "", netOff: !!a.netOff, roster: a.roster || [], cur: a.cur || "", pick: a.pick || "" });

/** 給畫面用的清單（沒有密碼）。 */
const all = () => list.map(pub);
const find = (id) => list.find((a) => a.id === id);

/** 新增或修改：password 給空字串＝不改密碼。回傳那個帳號（沒有密碼）。 */
function upsert({ id, username, label, password }) {
  username = String(username || "").trim().slice(0, 20);
  if (!username) throw new Error("帳號不能空白");
  if (id && list.some(a => a.id !== id && a.username.toLowerCase() === username.toLowerCase())) throw new Error("這個帳號已存在，請使用原本的帳號項目");
  let a = id ? find(id) : list.find((x) => x.username.toLowerCase() === username.toLowerCase());
  if (!a) {
    a = { id: crypto.randomBytes(6).toString("hex"), username, label: "" };
    list.push(a);
  }
  a.username = username;
  a.label = String(label || "").trim().slice(0, 20);
  if (password) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("這台電腦不能加密儲存密碼");
    a.passEnc = safeStorage.encryptString(String(password).slice(0, 72)).toString("base64");
  }
  save();
  return pub(a);
}

function remove(id) {
  list = list.filter((a) => a.id !== id);
  save();
}

/** 解開密碼；解不開（換了電腦、Windows 使用者）回傳空字串。 */
function password(id) {
  const a = find(id);
  if (!a?.passEnc) return "";
  try {
    return safeStorage.decryptString(Buffer.from(a.passEnc, "base64"));
  } catch {
    return "";
  }
}

/** VPN 設定檔（WireGuard .conf 全文）：跟密碼一樣用 Windows 內建加密；text 給空值＝移除。place 是給畫面看的位置名稱。 */
function setVpn(id, text, place) {
  const a = find(id);
  if (!a) throw new Error("找不到這個帳號");
  delete a.netIf; delete a.netOff; // VPN 和「走指定網卡」二選一；存新設定＝打開
  if (!text) { delete a.vpnEnc; delete a.vpnPlace; save(); return pub(a); }
  if (!safeStorage.isEncryptionAvailable()) throw new Error("這台電腦不能加密儲存 VPN 金鑰");
  a.vpnEnc = safeStorage.encryptString(String(text).slice(0, 4000)).toString("base64");
  a.vpnPlace = String(place || "").slice(0, 40);
  save();
  return pub(a);
}
/** 走指定網卡（手機 USB 網路、第二條撥接…）：網卡名稱不是祕密，明碼存。 */
function setNetIf(id, name) {
  const a = find(id);
  if (!a) throw new Error("找不到這個帳號");
  delete a.vpnEnc; delete a.vpnPlace; delete a.netOff;
  name =String(name || "").trim().slice(0, 80);
  if (name) a.netIf = name; else delete a.netIf;
  save();
  return pub(a);
}
/** 角色格（登入時從遊戲記下來，最多 4 格）：[{ id, name, cls 職業, lv 等級, ds 轉數 }]；cur＝目前／上次玩的角色 id。有變才存檔，回傳有沒有變。 */
function setRoster(id, roster, cur) {
  const a = find(id);
  if (!a || !Array.isArray(roster)) return false;
  const clean = roster.slice(0, 4).filter((c) => c && typeof c.id === "string" && /^[\w-]{1,64}$/.test(c.id))
    .map((c) => ({ id: c.id, name: String(c.name || "").slice(0, 40), cls: String(c.cls || "").slice(0, 20), lv: Math.max(0, c.lv | 0), ds: Math.max(0, c.ds | 0) }));
  const next = typeof cur === "string" && clean.some((c) => c.id === cur) ? cur : a.cur || "";
  if (JSON.stringify(clean) === JSON.stringify(a.roster || []) && next === (a.cur || "")) return false;
  a.roster = clean; if (next) a.cur = next; else delete a.cur;
  save();
  return true;
}
/** 選要開哪個角色（角色 id）；空字串＝不指定（照遊戲記的上次角色）。 */
function setPick(id, charId) {
  const a = find(id);
  if (!a) throw new Error("找不到這個帳號");
  if (charId && !(a.roster || []).some((c) => c.id === charId)) throw new Error("沒有這個角色");
  if ((a.pick || "") === (charId || "")) return pub(a);
  if (charId) a.pick = charId; else delete a.pick;
  save();
  return pub(a);
}
/** 暫時關掉／打開這個帳號的 VPN／網卡（設定保留，打開就恢復）。遊戲不鎖 IP 時用（使用者 2026-12-06）。 */
function setNetOn(id, on) {
  const a = find(id);
  if (!a) throw new Error("找不到這個帳號");
  if (on) delete a.netOff; else a.netOff = true;
  save();
  return pub(a);
}
/** 這個帳號的連線方式（給 vpn.start）：{ conf } / { iface } / null＝直連。關掉開關也算直連；any＝不管開關（測試連線用）。 */
function netSpec(id, any = false) {
  if (!any && find(id)?.netOff) return null;
  const conf = vpnConf(id);
  if (conf) return { conf };
  const a = find(id);
  return a?.netIf ? { iface: a.netIf } : null;
}
function vpnConf(id) {
  const a = find(id);
  if (!a?.vpnEnc) return "";
  try { return safeStorage.decryptString(Buffer.from(a.vpnEnc, "base64")); } catch { return ""; }
}

module.exports = { load, all, find: (id) => (find(id) ? pub(find(id)) : undefined), upsert, remove, password, setVpn, vpnConf, setNetIf, setNetOn, netSpec, setRoster, setPick };
