const { contextBridge, ipcRenderer } = require("electron");

// 帳號管理視窗（ui/accounts.html）。密碼只往主程式送（加密存起來），不會從主程式拿回來
contextBridge.exposeInMainWorld("accountsApi", {
  list: () => ipcRenderer.invoke("accounts:list"),
  save: (account) => ipcRenderer.invoke("accounts:save", account),
  remove: (id) => ipcRenderer.invoke("accounts:remove", id),
  use: (id) => ipcRenderer.invoke("accounts:use", id),
  login: (id) => ipcRenderer.invoke("accounts:login", id),
  setVisible: (id, on) => ipcRenderer.invoke("accounts:visible", { id, on }),
  close: (id) => ipcRenderer.invoke("accounts:close", id),
  showGame: (id) => ipcRenderer.invoke("accounts:show-game", id),
  finishLogin: (id) => ipcRenderer.invoke("accounts:finish-login", id),
  // VPN 設定檔只往主程式送（加密存起來），不會從主程式拿回來
  vpnSave: (id, conf) => ipcRenderer.invoke("accounts:vpn-save", { id, conf }),
  vpnRemove: (id) => ipcRenderer.invoke("accounts:vpn-remove", id),
  vpnTest: (id) => ipcRenderer.invoke("accounts:vpn-test", id),
  pickChar: (id, charId) => ipcRenderer.invoke("accounts:pick-char", { id, charId }),
  netOn: (id, on) => ipcRenderer.invoke("accounts:net-on", { id, on }),
  netList: () => ipcRenderer.invoke("accounts:net-list"),
  netSave: (id, iface) => ipcRenderer.invoke("accounts:net-save", { id, iface }),
  vpnGuide: () => ipcRenderer.invoke("accounts:vpn-guide"),
  onVpnStatus: (cb) => ipcRenderer.on("accounts:vpn-status", (_e, t) => cb(t)),
  onChanged: (cb) => ipcRenderer.on("accounts:changed", (_e, info) => cb(info)),
});
