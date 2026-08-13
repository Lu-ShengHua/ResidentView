"use strict";
const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const fetch = globalThis.fetch || require("./compat-fetch");

// 用户配置存放于安装目录旁的数据目录；安装/升级不会覆盖已有凭据。
const dataDir = path.join(app.getPath("appData"), "ResidentView");
fs.mkdirSync(dataDir, { recursive: true });
process.env.RESIDENTVIEW_DATA_DIR = dataDir;
process.env.PORT = process.env.PORT || "3100";
const configFile = path.join(dataDir, ".env");
const secretFile = path.join(dataDir, "credentials.bin");
// The user-facing copy is deliberately beside the application.  A stable AppData
// mirror restores it after an NSIS upgrade has replaced the installation folder.
const installDir = app.isPackaged ? path.resolve(process.resourcesPath, "..") : __dirname;
const credentialFile = path.join(installDir, "ResidentView 凭据.txt");
const credentialBackupFile = path.join(dataDir, "ResidentView 凭据.txt");
const legacyDirs = [...new Set([path.join(app.getPath("userData"), "ResidentView"), path.join(app.getPath("appData"), "resident-view", "ResidentView"), path.join(app.getPath("appData"), "ResidentView 住院患者看板", "ResidentView")])].filter(dir => path.resolve(dir) !== path.resolve(dataDir));
const migratedFiles = [];
for (const name of [".env", "credentials.bin", "data.json"]) {
  const target = path.join(dataDir, name);
  if (!fs.existsSync(target)) for (const legacy of legacyDirs) { const source=path.join(legacy,name); if (fs.existsSync(source)) { fs.copyFileSync(source,target); migratedFiles.push(name); break; } }
}
const hadConfigBeforeLaunch = fs.existsSync(configFile);
const hadSecretsBeforeLaunch = fs.existsSync(secretFile);
if (!fs.existsSync(configFile)) {
  const template = app.isPackaged ? path.join(process.resourcesPath, ".env.example") : path.join(__dirname, ".env.example");
  if (fs.existsSync(template)) fs.copyFileSync(template, configFile);
}
// 早期版本生成的配置仅含 *_HOST 占位符；仅迁移这些占位符，不覆盖用户后来填写的真实地址。
const template = app.isPackaged ? path.join(process.resourcesPath, ".env.example") : path.join(__dirname, ".env.example");
if (fs.existsSync(configFile) && fs.existsSync(template)) {
  let current = fs.readFileSync(configFile, "utf8"), defaults = fs.readFileSync(template, "utf8");
  for (const key of ["CMIS_API_BASE", "CMIS_WS_API_BASE", "EMR_API_BASE", "EMR_DC_API_BASE", "INPATIENT_EMR_BASE"]) {
    const defaultValue = defaults.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1];
    if (defaultValue && new RegExp(`^${key}=http://[A-Z_]+_HOST[^\\r\\n]*$`, "mi").test(current)) current = current.replace(new RegExp(`^${key}=.*$`, "mi"), `${key}=${defaultValue}`);
  }
  fs.writeFileSync(configFile, current);
}
const secretKeys = ["CMIS_USERNAME", "CMIS_PASSWORD", "CMIS_SESSION_TOKEN", "CMIS_SECONDARY_USERNAME", "CMIS_SECONDARY_PASSWORD", "CMIS_SECONDARY_SESSION_TOKEN", "EMR_USERNAME", "EMR_PASSWORD", "EMR_OAUTH_CLIENT_ID", "EMR_OAUTH_CLIENT_SECRET", "EMR_AUTHORIZATION_BASIC", "SCHEDULE_APP_ID", "SCHEDULE_LICENSE", "SCHEDULE_AES_KEY", "SCHEDULE_AES_IV", "SCHEDULE_RSA_PUBLIC", "SCHEDULE_RSA_PRIVATE"];
const publicKeys = ["CMIS_API_BASE", "CMIS_WARD_CODE", "CMIS_WARD_LABEL", "CMIS_HOSPITAL_CODE", "CMIS_SECONDARY_WARD_CODE", "CMIS_SECONDARY_WARD_LABEL", "EMR_WEB_BASE", "EMR_API_BASE", "EMR_DC_API_BASE", "INPATIENT_EMR_BASE", "EMR_BUSINESS_FIELD_CODE", "EMR_SYSTEM_CODE", "EMR_ROLE", "HOSPITAL_NO", "NEUROSURGERY_DEPT_CODE", "SCHEDULE_API_BASE", "SCHEDULE_USER_ID", "SCHEDULE_USER_NAME"];
function readSecrets() { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(secretFile))); } catch { return {}; } }
const credentialKeys = [...new Set([...publicKeys, ...secretKeys])];
function parseCredentials(file) { try { return Object.fromEntries(fs.readFileSync(file,"utf8").split(/\r?\n/).map(line=>line.match(/^\s*([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(([,key,value])=>[key,value])); } catch { return {}; } }
function elevatedCopyCredentials() {
  // Program Files is read-only to the normal app process.  The content is first
  // written to the user's private data folder, then this UAC-approved copy uses
  // only local paths (never the credential value on a command line).
  const copyCommand=`Copy-Item -LiteralPath '${credentialBackupFile.replace(/'/g,"''")}' -Destination '${credentialFile.replace(/'/g,"''")}' -Force`;
  const encoded=Buffer.from(copyCommand,"utf16le").toString("base64");
  execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-Command",`Start-Process -FilePath powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${encoded}'`],{windowsHide:true,stdio:"ignore"});
}
function writeCredentials(values) { const content = credentialKeys.map(key=>`${key}=${String(values[key] || "").replace(/\r?\n/g, "")}`).join("\r\n")+"\r\n"; fs.writeFileSync(credentialBackupFile,content,"utf8"); try { fs.writeFileSync(credentialFile,content,"utf8"); return { saved:true, elevated:false, error:"" }; } catch(error) { try { elevatedCopyCredentials(); if(fs.readFileSync(credentialFile,"utf8")===content) return {saved:true,elevated:true,error:""}; } catch(elevatedError) { return { saved:false, elevated:false, error:elevatedError.code || error.code || elevatedError.message || "无法写入安装目录" }; } return { saved:false, elevated:false, error:error.code || error.message || "无法写入安装目录" }; } }
function restoreRootCredentials() { if(fs.existsSync(credentialFile) || !fs.existsSync(credentialBackupFile)) return { saved:fs.existsSync(credentialFile), error:"" }; try { fs.copyFileSync(credentialBackupFile,credentialFile); return { saved:true,error:"" }; } catch(error) { return { saved:false,error:error.code || error.message || "无法写入安装目录" }; } }
restoreRootCredentials();
const inheritedCredentials = parseCredentials(credentialFile);
const inheritedSecrets = readSecrets();
for (const [key, value] of Object.entries({...inheritedSecrets,...inheritedCredentials})) if(value) process.env[key] = value;
require("./server");
function writeEnv(values) { let s = fs.existsSync(configFile) ? fs.readFileSync(configFile, "utf8") : "DEMO_MODE=false\n"; for (const key of publicKeys) if (values[key] !== undefined) { const line = `${key}=${String(values[key]).trim()}`; const re = new RegExp(`^${key}=.*$`, "m"); s = re.test(s) ? s.replace(re, line) : `${s}\n${line}`; process.env[key] = String(values[key]).trim(); } fs.writeFileSync(configFile, s); }
async function resolveCmisWard(username) {
  if (!username || !process.env.CMIS_API_BASE) return "";
  const configured=String(process.env.CMIS_WS_API_BASE || process.env.CMIS_API_BASE).replace(/\/$/, "");
  const endpoint=/\/wsInterface$/i.test(configured) ? configured : `${configured}/wsInterface`;
  const form=new URLSearchParams({
    servicePath:JSON.stringify({jarName:"",classPath:"",sqlId:"get_user_baseinfo",methodName:"interfaceDql"}),
    jsonParam:JSON.stringify({user_id:username}),
    callInfo:JSON.stringify({licence:"Minimax-Jax-Rs-2020-07"})
  });
  const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
  if(!response.ok) throw Error(`CMIS 病区识别失败（${response.status}）`);
  const raw=await response.json(), payload=typeof raw.data==="string"?JSON.parse(raw.data):(raw.data||raw.rows||raw.result||raw), rows=Array.isArray(payload)?payload:(payload?.rows||payload?.data?.rows||payload?.data||payload?.result||[]), user=(Array.isArray(rows)?rows:[rows])[0]||{};
  const ward=String(user.ward_id || user.in_ward_id || user.wards || user.those_ward || "").trim();
  if(!ward) throw Error("CMIS 病区识别失败：账号未返回病区代码");
  const labelValues=[user.ward_no,user.ward_code,user.ward_name,user.ward_desc,user.dept_name,...Object.values(user)];
  let label="";for(const value of labelValues){const match=String(value??"").toUpperCase().match(/(?:^|[^A-Z0-9])(C\s*0*\d{1,3})(?:[^A-Z0-9]|$)/);if(match){label=match[1].replace(/\s+/g,"");break}}
  return {ward,label};
}
ipcMain.handle("settings:get", () => { const rootStatus=restoreRootCredentials(), values={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)}; for(const key of credentialKeys) if(values[key] === undefined) values[key]=process.env[key] || ""; return { values, credentialPath:credentialFile, rootCredentialSaved:rootStatus.saved, rootCredentialError:rootStatus.error, savedSecrets:Object.fromEntries(secretKeys.map(k => [k, Boolean(values[k])])) }; });
ipcMain.handle("settings:save", async (_event, values) => { const all={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile),...(values || {})}; for(const key of credentialKeys) if(all[key] !== undefined) process.env[key]=String(all[key]).trim(); writeEnv(all); let rootStatus=writeCredentials(all); const verified=parseCredentials(rootStatus.saved?credentialFile:credentialBackupFile); const saved=secretKeys.filter(key=>Boolean(all[key])); if(!saved.every(key=>verified[key]===String(all[key]).trim())) throw Error("凭据文本回读校验失败"); let primaryWard="",secondaryWard="",primaryWardLabel="",secondaryWardLabel="",wardWarning=""; try { const primary=await resolveCmisWard(process.env.CMIS_USERNAME),secondary=process.env.CMIS_SECONDARY_USERNAME ? await resolveCmisWard(process.env.CMIS_SECONDARY_USERNAME) : {ward:"",label:""}; primaryWard=primary.ward;primaryWardLabel=primary.label;secondaryWard=secondary.ward;secondaryWardLabel=secondary.label; writeEnv({CMIS_WARD_CODE:primaryWard,CMIS_WARD_LABEL:primaryWardLabel,CMIS_SECONDARY_WARD_CODE:secondaryWard,CMIS_SECONDARY_WARD_LABEL:secondaryWardLabel}); all.CMIS_WARD_CODE=primaryWard;all.CMIS_WARD_LABEL=primaryWardLabel;all.CMIS_SECONDARY_WARD_CODE=secondaryWard;all.CMIS_SECONDARY_WARD_LABEL=secondaryWardLabel; if(!rootStatus.elevated) rootStatus=writeCredentials(all); } catch(error) { wardWarning=error.message; } process.env.RESIDENTVIEW_AUTH_REVISION = String(Date.now()); return { ok:true, verified:true, rootCredentialSaved:rootStatus.saved, rootCredentialElevated:rootStatus.elevated, rootCredentialPath:credentialFile, rootCredentialError:rootStatus.error, savedSecrets:saved, resolvedWards:{primary:primaryWard,secondary:secondaryWard}, resolvedWardLabels:{primary:primaryWardLabel,secondary:secondaryWardLabel}, wardWarning }; });
ipcMain.handle("logs:open", async () => { const logs = path.join(dataDir, "logs"); fs.mkdirSync(logs, { recursive:true }); return shell.openPath(logs); });
ipcMain.handle("app:info", () => ({ version:app.getVersion(), edition:process.versions.electron.startsWith("22.")?"Win7 Legacy":"", inheritedCredentials:Object.keys(inheritedCredentials).length>0 || (hadSecretsBeforeLaunch && Object.keys(inheritedSecrets).length>0), inheritedConfig:hadConfigBeforeLaunch, migratedFiles }));

function createWindow() {
  const win = new BrowserWindow({ width: 1400, height: 900, minWidth: 1000, minHeight: 650, title: "ResidentView｜住院患者看板", webPreferences: { preload:path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.removeMenu();
  win.loadURL(`http://127.0.0.1:${process.env.PORT}`).catch(err => dialog.showErrorBox("ResidentView 启动失败", err.message));
}
app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
