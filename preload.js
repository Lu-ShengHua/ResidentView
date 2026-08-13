"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("residentView", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: values => ipcRenderer.invoke("settings:save", values),
  openLogs: () => ipcRenderer.invoke("logs:open"),
  getAppInfo: () => ipcRenderer.invoke("app:info")
});
