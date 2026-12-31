// 每個帳號各走自己的 VPN 出口（遊戲「同一個網路位址只能一個帳號在線」）。
// 玩家在桌寵管理貼上 WireGuard 設定檔（Surfshark 等 VPN 帳號頁下載的 .conf），桌寵在本機開一個只給自己用的轉接
// （sing-box，127.0.0.1 隨機埠，不改整台電腦的網路），再讓這隻桌寵的遊戲視窗和登入用 Chrome 走這個轉接。
// 金鑰用 Windows 內建加密存在 accounts.json（同密碼），不寫進紀錄檔；轉接啟動後就刪掉暫存設定檔。
"use strict";
const { app, net, session } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const dns = require("dns").promises;
const netMod = require("net");
const { spawn, spawnSync } = require("child_process");

// sing-box 官方免安裝版（GitHub SagerNet/sing-box 發行頁），下載後核對 SHA256 才用。
const SB_VERSION = "1.14.7";
const SB_URL = `https://github.com/SagerNet/sing-box/releases/download/v${SB_VERSION}/sing-box-${SB_VERSION}-windows-amd64.zip`;
const SB_SHA256 = "61b1041bf371c8c275fca15987419110a1a4f4fae3221d89b40c6b4b84cb9924";

const dir = () => path.join(app.getPath("userData"), "vpn");
const exePath = () => path.join(dir(), `sing-box-${SB_VERSION}.exe`);
const running = new Map(); // accountId → { proc, port, proxy, key }
const starting = new Map(); // accountId → Promise

/** 解析 WireGuard .conf；格式不對就丟出看得懂的錯誤。 */
function parseConf(text) {
  const s = {}; let sec = "";
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/[#;].*$/, "").trim();
    if (!line) continue;
    const h = line.match(/^\[(\w+)\]$/);
    if (h) { sec = h[1].toLowerCase(); s[sec] = s[sec] || {}; continue; }
    const kv = line.match(/^([^=]+?)\s*=\s*(.+)$/);
    if (kv && sec) s[sec][kv[1].trim().toLowerCase()] = kv[2].trim();
  }
  const i = s.interface || {}, p = s.peer || {};
  const key = /^[A-Za-z0-9+/]{42,43}=$/;
  if (!key.test(i.privatekey || "")) throw new Error("設定檔裡找不到 PrivateKey（請貼完整的 WireGuard 設定檔）");
  if (!key.test(p.publickey || "")) throw new Error("設定檔裡找不到伺服器的 PublicKey");
  const ep = (p.endpoint || "").match(/^\[?([^\]]+?)\]?:(\d+)$/);
  if (!ep) throw new Error("設定檔裡找不到 Endpoint（伺服器位址:埠）");
  const address = (i.address || "").split(",").map((a) => a.trim()).filter(Boolean);
  if (!address.length) throw new Error("設定檔裡找不到 Address");
  return {
    privateKey: i.privatekey, address, dns: (i.dns || "").split(",").map((a) => a.trim()).filter(Boolean)[0] || "1.1.1.1",
    mtu: Number(i.mtu) || 1280, publicKey: p.publickey, psk: key.test(p.presharedkey || "") ? p.presharedkey : undefined,
    host: ep[1], port: Number(ep[2]),
  };
}
/** 給畫面看的名稱：Surfshark 的 jp-tok.prod.surfshark.com → jp-tok。 */
const placeOf = (c) => (/^[a-z]{2}-[a-z0-9]+\./i.test(c.host) ? c.host.split(".")[0] : c.host);

async function sha256(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (d) => h.update(d)).on("end", () => res(h.digest("hex"))).on("error", rej);
  });
}
let ensuring;
/** 第一次用 VPN 時下載 sing-box（約 20MB），之後沿用。 */
function ensureBinary(onStatus = () => {}) {
  if (fs.existsSync(exePath())) return Promise.resolve(exePath());
  return ensuring ||= (async () => {
    fs.mkdirSync(dir(), { recursive: true });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "raja-sb-"));
    try {
      onStatus("第一次使用 VPN：下載轉接程式（約 20MB）…");
      const r = await net.fetch(SB_URL);
      if (!r.ok) throw new Error(`下載轉接程式失敗（${r.status}）`);
      const zip = path.join(tmp, "sb.zip");
      fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
      if ((await sha256(zip)) !== SB_SHA256) throw new Error("下載的轉接程式檢查碼不符，已丟棄");
      const out = path.join(tmp, "x");
      fs.mkdirSync(out);
      let ok = spawnSync("tar", ["-xf", zip, "-C", out], { windowsHide: true }).status === 0;
      if (!ok) ok = spawnSync("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${out}' -Force`], { windowsHide: true }).status === 0;
      const exe = path.join(out, `sing-box-${SB_VERSION}-windows-amd64`, "sing-box.exe");
      if (!ok || !fs.existsSync(exe)) throw new Error("解壓縮轉接程式失敗");
      fs.copyFileSync(exe, exePath());
      return exePath();
    } finally {
      ensuring = undefined;
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
  })();
}

const freePort = () => new Promise((res, rej) => {
  const s = netMod.createServer();
  s.unref(); s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => res(port)); });
});
const canConnect = (port) => new Promise((res) => {
  const c = netMod.connect({ host: "127.0.0.1", port }, () => { c.destroy(); res(true); });
  c.on("error", () => res(false));
  c.setTimeout(1000, () => { c.destroy(); res(false); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 電腦上有 IPv4 的網卡（手機 USB 網路、第二條撥接等），給畫面選。 */
function interfaces() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    const v4 = (list || []).filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."));
    if (v4.length) out.push({ name, address: v4.map((a) => a.address).join(", ") });
  }
  return out;
}
/** 從某個本機位址（＝某張網卡）連到遊戲網站，問 Cloudflare 看到的對外 IP；localAddress 空＝電腦預設網路。 */
function publicIpVia(localAddress) {
  return new Promise((resolve) => {
    const req = require("https").get({ host: "play.17raja.com", path: "/cdn-cgi/trace", family: 4, timeout: 6000, ...(localAddress ? { localAddress } : {}) }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => { if (body.length < 4000) body += d; });
      res.on("end", () => resolve((body.match(/^ip=([0-9.]+)$/m) || [])[1] || ""));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(""));
  });
}
/** 網卡清單＋各自的對外 IP（連不上外網的 ip 為空）。home＝電腦預設網路的對外 IP。 */
async function interfacesWithIp() {
  const list = interfaces();
  const [home, ...ips] = await Promise.all([publicIpVia(""), ...list.map((n) => publicIpVia(n.address.split(", ")[0]))]);
  return { home, interfaces: list.map((n, i) => ({ name: n.name, ip: ips[i] })) };
}
/** 帳號的連線方式：{ conf }＝WireGuard 設定檔；{ iface }＝直接走指定網卡（不經 VPN）。 */
const specKey = (spec) => crypto.createHash("sha256").update(spec.conf ? "conf:" + spec.conf : "iface:" + spec.iface).digest("hex");
const specLabel = (spec) => (spec.conf ? placeOf(parseConf(spec.conf)) : `網卡：${spec.iface}`);
function configFor(spec, port, host, c) {
  const inbounds = [{ type: "http", tag: "in", listen: "127.0.0.1", listen_port: port }];
  if (spec.iface) {
    // 網卡不見（手機拔掉）時連線直接失敗，不會偷偷改走預設網路
    return { log: { level: "error" }, inbounds, outbounds: [{ type: "direct", tag: "nic", bind_interface: spec.iface }],
      dns: { servers: [{ type: "udp", tag: "nic-dns", server: "1.1.1.1", detour: "nic" }], final: "nic-dns" }, route: { final: "nic" } };
  }
  return {
    log: { level: "error" }, inbounds,
    endpoints: [{ type: "wireguard", tag: "wg", system: false, mtu: c.mtu, address: c.address, private_key: c.privateKey,
      peers: [{ address: host, port: c.port, public_key: c.publicKey, ...(c.psk ? { pre_shared_key: c.psk } : {}), allowed_ips: ["0.0.0.0/0", "::/0"], persistent_keepalive_interval: 25 }] }],
    dns: { servers: [{ type: "udp", tag: "vpn-dns", server: c.dns, detour: "wg" }], final: "vpn-dns" },
    route: { final: "wg" },
  };
}

/** 開（或沿用）這個帳號的轉接，回傳 "http://127.0.0.1:埠"。spec 見 specKey。 */
function start(id, spec, onStatus) {
  if (typeof spec === "string") spec = { conf: spec };
  const key = specKey(spec);
  const cur = running.get(id);
  if (cur && cur.key === key && cur.proc.exitCode === null) return Promise.resolve(cur.proxy);
  if (cur) stop(id);
  if (starting.has(id)) return starting.get(id);
  const p = (async () => {
    const c = spec.conf ? parseConf(spec.conf) : null;
    if (!c && !interfaces().some((n) => n.name === spec.iface)) throw new Error(`找不到網卡「${spec.iface}」（手機沒接上、或分享網路沒開？）`);
    const exe = await ensureBinary(onStatus);
    let host = c?.host;
    if (c && !netMod.isIP(host)) host = (await dns.lookup(host, { family: 4 })).address;
    const port = await freePort();
    const cfg = configFor(spec, port, host, c);
    const file = path.join(dir(), `run-${id}-${port}.json`);
    fs.writeFileSync(file, JSON.stringify(cfg), { mode: 0o600 });
    const proc = spawn(exe, ["run", "-c", file], { windowsHide: true, stdio: "ignore" });
    try {
      let up = false;
      for (let t = 0; t < 40 && proc.exitCode === null; t++) { if (await canConnect(port)) { up = true; break; } await sleep(250); }
      if (!up) { try { proc.kill(); } catch {} throw new Error(spec.conf ? "VPN 轉接沒有啟動，請確認設定檔是否完整" : "網卡轉接沒有啟動"); }
    } finally {
      setTimeout(() => { try { fs.rmSync(file, { force: true }); } catch {} }, 1500); // 已讀進記憶體，不留金鑰在硬碟
    }
    const proxy = `http://127.0.0.1:${port}`;
    running.set(id, { proc, port, proxy, key });
    proc.on("exit", () => { if (running.get(id)?.proc === proc) running.delete(id); });
    return proxy;
  })().finally(() => starting.delete(id));
  starting.set(id, p);
  return p;
}
function stop(id) {
  const r = running.get(id);
  running.delete(id);
  if (r) try { r.proc.kill(); } catch {}
}
function stopAll() { for (const id of [...running.keys()]) stop(id); }
const proxyOf = (id) => running.get(id)?.proxy || "";

/** 測試：開轉接後查對外 IP；回傳 { ip, place, home }（home＝電腦預設網路的 IP，相同就是沒分開）。 */
async function test(id, spec, onStatus) {
  if (typeof spec === "string") spec = { conf: spec };
  const place = specLabel(spec);
  const runId = `test-${id}`; // 另開一條測試用轉接，不影響正在掛機的那條
  const proxy = await start(runId, spec, onStatus);
  try {
    const ses = session.fromPartition(`raja-vpn-test-${id}`); // 不存檔的暫時 session，不帶遊戲登入資料
    await ses.setProxy({ mode: "fixed_servers", proxyRules: proxy });
    await ses.closeAllConnections?.();
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await ses.fetch("https://api.ipify.org?format=json", { cache: "no-store", signal: ctl.signal });
      const { ip } = await r.json();
      let home = "";
      try { home = (await (await net.fetch("https://api.ipify.org?format=json", { cache: "no-store", signal: ctl.signal })).json()).ip; } catch {}
      return { ip, place, home };
    } finally { clearTimeout(timer); }
  } finally { stop(runId); }
}

/** 上次異常結束留下的轉接（只認桌寵自己的那支 exe）。 */
function cleanupStale() {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    for (const f of fs.readdirSync(dir())) if (/^run-.*\.json$/.test(f)) fs.rmSync(path.join(dir(), f), { force: true });
    // exe 檔名帶版號（sing-box-1.14.7.exe），只有桌寵會用這個名字；同步做完再開桌寵，免得誤殺新開的轉接。
    spawnSync("taskkill", ["/F", "/IM", path.basename(exePath())], { windowsHide: true, stdio: "ignore", timeout: 5000 });
  } catch {}
}

module.exports = { parseConf, placeOf, interfaces, interfacesWithIp, specLabel, start, stop, stopAll, proxyOf, test, cleanupStale };
