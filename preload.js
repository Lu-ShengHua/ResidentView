"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("residentView", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: values => ipcRenderer.invoke("settings:save", values),
  openLogs: () => ipcRenderer.invoke("logs:open"),
  openPacs: url => ipcRenderer.invoke("pacs:open", url),
  openEmr: patientId => ipcRenderer.invoke("emr:open", patientId),
  openSchedule: url => ipcRenderer.invoke("schedule:open", url),
  getAppInfo: () => ipcRenderer.invoke("app:info"),
  onPatientsUpdated: callback => ipcRenderer.on("patients:updated", (_event, data) => callback(data)),
  onOpenResultCenter: callback => ipcRenderer.on("results:open", () => callback())
  ,getRemoteStatus: () => ipcRenderer.invoke("remote:status")
  ,testRemote: () => ipcRenderer.invoke("remote:test")
  ,uploadRemote: () => ipcRenderer.invoke("remote:upload")
  ,createMobilePairing: () => ipcRenderer.invoke("remote:pairing")
  ,getRemoteDevices: () => ipcRenderer.invoke("remote:devices")
  ,revokeRemoteDevice: deviceId => ipcRenderer.invoke("remote:revoke", deviceId)
});
