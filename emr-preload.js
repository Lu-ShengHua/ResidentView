"use strict";
const { ipcRenderer } = require("electron");

try {
  if (window.top === window && location.origin === "http://132.147.100.33" && /^\/EMR\/emrviewdoctor\/html\/index\.html$/i.test(location.pathname)) {
    const context = ipcRenderer.sendSync("emr:launch-context") || {};
    if (!context.patientId || !context.token) throw Error("EMR launch context unavailable");
    sessionStorage.clear();
    const values = {
      Token: context.token,
      PATHosPatientID: context.patientId,
      UserCode: context.userCode,
      DocCode: context.userCode,
      Role: context.role,
      SYS: context.systemCode,
      HospitalCode: context.hospitalCode
    };
    for (const [key, value] of Object.entries(values)) {
      if (String(value || "").trim()) sessionStorage.setItem(key, String(value));
    }
    ipcRenderer.send("emr:context-ready");
  }
} catch {
  ipcRenderer.send("emr:context-failed");
}
