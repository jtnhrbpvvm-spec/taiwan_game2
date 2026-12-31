const { contextBridge, ipcRenderer } = require("electron");

// 釋放記憶體視窗（ui/memory.html）：讀／改顯示卡程式記憶體上限
contextBridge.exposeInMainWorld("memoryApi", {
  get: () => ipcRenderer.invoke("memory:get"),
  set: (mb) => ipcRenderer.invoke("memory:set", mb),
});
