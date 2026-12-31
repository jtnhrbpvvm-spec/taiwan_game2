const { contextBridge, ipcRenderer } = require("electron");
const kind = process.argv.find(v => v.startsWith("--raja-settings="))?.split("=")[1];
let current, initial;
function accept(next) {
  if (next && !next.error && (!current || next.revision >= current.revision)) current = next;
  return next?.error ? next : current;
}
async function context() { return accept(await ipcRenderer.invoke("settings:context")); }
async function ensure() {
  if (!current) { initial ||= context().finally(() => { initial = null; }); await initial; }
  return current;
}
async function call(method, ...args) {
  const c = await ensure();
  if (!c) return { ready: false, error: "設定視窗尚未就緒" };
  const request = { kind, targetId: c.targetId, revision: c.revision, method, args };
  const result = await ipcRenderer.invoke("settings:call", request);
  if (current?.targetId !== request.targetId || current?.revision !== request.revision || result?.stale) return { stale: true };
  return result?.data ?? result;
}
contextBridge.exposeInMainWorld("petSettingsApi", {
  context,
  select: async id => accept(await ipcRenderer.invoke("settings:select", id)),
});
const api = { get: () => call("get"), set: (...args) => call("set", ...args) };
if (kind === "life") { api.save = cfg => call("save", cfg); api.buyTool = skill => call("buyTool", skill); }
if (kind === "idle") api.share = on => call("share", on);
if (kind === "dismantle") api.run = cfg => call("run", cfg);
if (kind === "forge") {
  api.get = sel => call("get", sel);
  api.run = job => call("run", job); api.stop = () => call("stop");
  api.items = (fn, ...args) => call("items", fn, ...args);
  api.fuseSet = cfg => call("fuseSet", cfg); // 自動合成（1.0.86 從「補給、合成與配點」搬過來）
}
if (kind === "auto") api.onStatus = cb => {
  let running = false;
  const refresh = async () => {
    if (running) return;
    running = true;
    try { const s = await call("get"); if (s?.settings && !s.stale) cb(s); } finally { running = false; }
  };
  const timer = setInterval(refresh, 2000);
  window.addEventListener("unload", () => clearInterval(timer), { once: true });
};
contextBridge.exposeInMainWorld(`${kind}Api`, api);
