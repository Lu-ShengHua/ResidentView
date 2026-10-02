"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("residentPet", {
  getPatients: () => ipcRenderer.invoke("pet:patients"),
  refresh: () => ipcRenderer.invoke("pet:refresh"),
  openMain: section => ipcRenderer.invoke("pet:open-main", section),
  setCompact: compact => ipcRenderer.invoke("pet:set-compact", compact)
});
