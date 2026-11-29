const { contextBridge, ipcRenderer } = require("electron");

// 物品欄與交易視窗（ui/inv.html）
contextBridge.exposeInMainWorld("invApi", {
  get: () => ipcRenderer.invoke("inv:get"),
  trade: (req) => ipcRenderer.invoke("inv:trade", req),
  cancel: () => ipcRenderer.invoke("inv:cancel"),
  warehouse: (req) => ipcRenderer.invoke("inv:warehouse", req),
  // 自動販售：道具分類清單、改設定（scope＝"global" 或桌寵 key）
  // 遊戲圖示格子、滑鼠提示卡片、立繪、遊戲樣式
  slots: (id, list) => ipcRenderer.invoke("inv:slots", id, list),
  hover: (id, sig, where) => ipcRenderer.invoke("inv:hover", id, sig, where),
  figure: (id) => ipcRenderer.invoke("inv:figure", id),
  style: (id) => ipcRenderer.invoke("inv:style", id),
  catalog: () => ipcRenderer.invoke("inv:catalog"),
  sellSet: (scope, cfg) => ipcRenderer.invoke("inv:sell-set", scope, cfg),
  onStatus: (cb) => ipcRenderer.on("inv:status", (_e, st) => cb(st)),
});
