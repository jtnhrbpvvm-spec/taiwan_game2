const { contextBridge, ipcRenderer } = require("electron");

// 每個呼叫都回傳一個結果物件：出錯是 { error }，使用者自己取消是 { canceled }，其餘看各功能
contextBridge.exposeInMainWorld("savesApi", {
  exportToFile: () => ipcRenderer.invoke("saves:export"),
  pickFile: () => ipcRenderer.invoke("saves:pick-file"),
  pickVertical: (id) => ipcRenderer.invoke("saves:pick-vertical", id),
  listVertical: () => ipcRenderer.invoke("saves:list-vertical"),
  offerVertical: () => ipcRenderer.invoke("saves:offer-vertical"),
  webInfo: () => ipcRenderer.invoke("saves:web-info"),
  webOpen: (browser, site) => ipcRenderer.invoke("saves:web-open", browser, site),
  info: () => ipcRenderer.invoke("saves:info"),
  pickBackup: (key) => ipcRenderer.invoke("saves:pick-backup", key),
  accounts: {
    list: () => ipcRenderer.invoke("accounts:list"),
    checkName: (name) => ipcRenderer.invoke("accounts:check-name", name),
    add: (name, withSave) => ipcRenderer.invoke("accounts:add", name, withSave),
    pickCopy: (id) => ipcRenderer.invoke("accounts:pick-copy", id),
    rename: (id, name) => ipcRenderer.invoke("accounts:rename", id, name),
    remove: (id) => ipcRenderer.invoke("accounts:remove", id),
    start: (id, force) => ipcRenderer.invoke("accounts:start", id, force),
    stop: (id) => ipcRenderer.invoke("accounts:stop", id),
    solo: (id) => ipcRenderer.invoke("accounts:solo", id),
    open: (id, what, force) => ipcRenderer.invoke("accounts:open", id, what, force),
    onChanged: (fn) => ipcRenderer.on("accounts:changed", () => fn()),
  },
  makeCode: () => ipcRenderer.invoke("saves:make-code"),
  fetchCode: (code) => ipcRenderer.invoke("saves:fetch-code", code),
  confirmImport: () => ipcRenderer.invoke("saves:confirm-import"),
  cancelImport: () => ipcRenderer.send("saves:cancel-import"),
});
