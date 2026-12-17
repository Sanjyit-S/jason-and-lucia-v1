const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("lucia", {
  perform: (action, data) => ipcRenderer.invoke("lucia", action, data),
  onView: (callback) => ipcRenderer.on("view", (_, data) => callback(data)),
});
