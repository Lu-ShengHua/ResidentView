"use strict";
const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, Menu, Tray } = require("electron");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const fetch = globalThis.fetch || require("./compat-fetch");
const crypto = require("crypto");
const QRCode = require("qrcode");
const { migrateLegacy } = require("./legacy-migration");

let mainWindow=null,emrWindow=null,tray=null,quitting=false;
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on("second-instance",()=>{if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();}});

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
const secretKeys = ["CMIS_USERNAME", "CMIS_PASSWORD", "CMIS_SESSION_TOKEN", "CMIS_SECONDARY_USERNAME", "CMIS_SECONDARY_PASSWORD", "CMIS_SECONDARY_SESSION_TOKEN", "EMR_USERNAME", "EMR_PASSWORD", "EMR_OAUTH_CLIENT_ID", "EMR_OAUTH_CLIENT_SECRET", "EMR_AUTHORIZATION_BASIC", "SCHEDULE_APP_ID", "SCHEDULE_LICENSE", "SCHEDULE_AES_KEY", "SCHEDULE_AES_IV", "SCHEDULE_RSA_PUBLIC", "SCHEDULE_RSA_PRIVATE", "RELAY_AGENT_TOKEN", "RELAY_CLIENT_CERT_PASSWORD", "REMOTE_GROUP_KEY", "RESIDENTVIEW_STATE_KEY"];
const publicKeys = ["CMIS_API_BASE", "CMIS_WARD_CODE", "CMIS_WARD_LABEL", "CMIS_HOSPITAL_CODE", "CMIS_SECONDARY_WARD_CODE", "CMIS_SECONDARY_WARD_LABEL", "EMR_WEB_BASE", "EMR_API_BASE", "EMR_DC_API_BASE", "INPATIENT_EMR_BASE", "PRI_LAB_BASE", "EMR_BUSINESS_FIELD_CODE", "EMR_SYSTEM_CODE", "EMR_ROLE", "HOSPITAL_NO", "NEUROSURGERY_DEPT_CODE", "SCHEDULE_API_BASE", "SCHEDULE_USER_ID", "SCHEDULE_USER_NAME", "REMOTE_ENABLED", "REMOTE_ALLOW_REFRESH", "RELAY_AGENT_URL", "RELAY_MOBILE_URL", "RELAY_AGENT_ID", "RELAY_CA_PATH", "RELAY_CLIENT_CERT_PATH", "RELAY_CLIENT_KEY_PATH", "REMOTE_KEY_VERSION"];
const credentialKeys = [...new Set([...publicKeys, ...secretKeys])];
const legacyDirs = [app.getPath("userData"),path.join(app.getPath("userData"),"ResidentView"),path.join(app.getPath("appData"),"resident-view"),path.join(app.getPath("appData"),"resident-view","ResidentView"),path.join(app.getPath("appData"),"ResidentView 住院患者看板"),path.join(app.getPath("appData"),"ResidentView 住院患者看板","ResidentView"),installDir,process.resourcesPath,path.dirname(process.execPath),process.cwd()];
const migration = migrateLegacy({dataDir,legacyDirs,credentialKeys});
const migratedFiles = migration.migratedFiles;
const hadConfigBeforeLaunch = fs.existsSync(configFile);
const hadSecretsBeforeLaunch = fs.existsSync(secretFile);
const configTemplateName = app.isPackaged ? ".env.release.example" : ".env.example";
if (!fs.existsSync(configFile)) {
  const template = path.join(app.isPackaged ? process.resourcesPath : __dirname, configTemplateName);
  if (fs.existsSync(template)) fs.copyFileSync(template, configFile);
}
// 早期版本生成的配置仅含 *_HOST 占位符；仅迁移这些占位符，不覆盖用户后来填写的真实地址。
const template = path.join(app.isPackaged ? process.resourcesPath : __dirname, configTemplateName);
if (fs.existsSync(configFile) && fs.existsSync(template)) {
  let current = fs.readFileSync(configFile, "utf8"), defaults = fs.readFileSync(template, "utf8");
  for (const key of ["CMIS_API_BASE", "CMIS_WS_API_BASE", "EMR_API_BASE", "EMR_DC_API_BASE", "INPATIENT_EMR_BASE"]) {
    const defaultValue = defaults.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1];
    if (defaultValue && new RegExp(`^${key}=http://[A-Z_]+_HOST[^\\r\\n]*$`, "mi").test(current)) current = current.replace(new RegExp(`^${key}=.*$`, "mi"), `${key}=${defaultValue}`);
  }
  fs.writeFileSync(configFile, current);
}
function readSecrets() { try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(secretFile))); } catch { return {}; } }
function writeSecrets(values) { if(!safeStorage.isEncryptionAvailable()) throw Error("Windows 安全存储当前不可用"); const secrets=Object.fromEntries(secretKeys.map(key=>[key,String(values[key]||"")]).filter(([,value])=>value)); const temporary=`${secretFile}.tmp`; fs.writeFileSync(temporary,safeStorage.encryptString(JSON.stringify(secrets))); fs.renameSync(temporary,secretFile); return secrets; }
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
const inheritedCredentials = {...migration.credentials,...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)};
const inheritedSecrets = readSecrets();
for (const [key, value] of Object.entries({...inheritedSecrets,...inheritedCredentials})) if(value) process.env[key] = value;
if(!process.env.RESIDENTVIEW_STATE_KEY)process.env.RESIDENTVIEW_STATE_KEY=crypto.randomBytes(32).toString("base64");
let residentServer=null;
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
ipcMain.handle("settings:get", () => { const rootStatus=restoreRootCredentials(), persisted={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)}, secrets=readSecrets(), values={}; for(const key of credentialKeys) values[key]=persisted[key]??secrets[key]??process.env[key]??""; return { values, credentialPath:credentialFile, rootCredentialSaved:rootStatus.saved, rootCredentialError:rootStatus.error, savedSecrets:Object.fromEntries(secretKeys.map(k => [k, Boolean(values[k])])), remoteStatus:residentServer.remoteAgent.getStatus() }; });
ipcMain.handle("settings:save", async (_event, values) => { const priorSecrets={...inheritedCredentials,...readSecrets()},all={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)}; for(const key of publicKeys)if(values?.[key]!==undefined)all[key]=String(values[key]).trim();for(const key of secretKeys){const supplied=String(values?.[key]||"").trim();all[key]=supplied||priorSecrets[key]||"";}if(all.REMOTE_ENABLED==="true"&&!all.REMOTE_GROUP_KEY)all.REMOTE_GROUP_KEY=crypto.randomBytes(32).toString("base64");if(!all.REMOTE_KEY_VERSION)all.REMOTE_KEY_VERSION="1";for(const key of credentialKeys)process.env[key]=String(all[key]||"").trim();writeEnv(all);writeSecrets(all);let rootStatus=writeCredentials(all);let primaryWard="",secondaryWard="",primaryWardLabel="",secondaryWardLabel="",wardWarning="";try{const primary=await resolveCmisWard(process.env.CMIS_USERNAME),secondary=process.env.CMIS_SECONDARY_USERNAME?await resolveCmisWard(process.env.CMIS_SECONDARY_USERNAME):{ward:"",label:""};primaryWard=primary.ward;primaryWardLabel=primary.label;secondaryWard=secondary.ward;secondaryWardLabel=secondary.label;writeEnv({CMIS_WARD_CODE:primaryWard,CMIS_WARD_LABEL:primaryWardLabel,CMIS_SECONDARY_WARD_CODE:secondaryWard,CMIS_SECONDARY_WARD_LABEL:secondaryWardLabel});Object.assign(all,{CMIS_WARD_CODE:primaryWard,CMIS_WARD_LABEL:primaryWardLabel,CMIS_SECONDARY_WARD_CODE:secondaryWard,CMIS_SECONDARY_WARD_LABEL:secondaryWardLabel});if(!rootStatus.elevated)rootStatus=writeCredentials(all);}catch(error){wardWarning=error.message;}process.env.RESIDENTVIEW_AUTH_REVISION=String(Date.now());residentServer.remoteAgent.reconfigure();return {ok:true,verified:true,rootCredentialSaved:rootStatus.saved,rootCredentialElevated:rootStatus.elevated,rootCredentialPath:credentialFile,rootCredentialError:rootStatus.error,savedSecrets:secretKeys.filter(key=>Boolean(all[key])),resolvedWards:{primary:primaryWard,secondary:secondaryWard},resolvedWardLabels:{primary:primaryWardLabel,secondary:secondaryWardLabel},wardWarning,remoteStatus:residentServer.remoteAgent.getStatus()};});
ipcMain.handle("remote:status",()=>residentServer.remoteAgent.getStatus());
ipcMain.handle("remote:test",()=>residentServer.remoteAgent.testConnection());
ipcMain.handle("remote:upload",()=>residentServer.remoteAgent.uploadSnapshot("manual"));
ipcMain.handle("remote:pairing",async()=>{const pairing=await residentServer.remoteAgent.createPairing();return {...pairing,qrDataUrl:await QRCode.toDataURL(JSON.stringify(pairing),{errorCorrectionLevel:"M",margin:1,width:440})};});
ipcMain.handle("remote:devices",()=>residentServer.remoteAgent.listDevices());
ipcMain.handle("remote:revoke",async(_event,deviceId)=>{const result=await residentServer.remoteAgent.revokeDevice(deviceId);const all={...readSecrets(),REMOTE_GROUP_KEY:result.rotatedKey};process.env.REMOTE_GROUP_KEY=result.rotatedKey;writeSecrets(all);writeEnv({REMOTE_KEY_VERSION:String(result.keyVersion)});await residentServer.remoteAgent.uploadSnapshot("key-rotation");return result;});
ipcMain.handle("logs:open", async () => { const logs = path.join(dataDir, "logs"); fs.mkdirSync(logs, { recursive:true }); return shell.openPath(logs); });
ipcMain.handle("pacs:open",async(_event,value)=>{const url=new URL(String(value||""));if(url.protocol!=="http:"||url.hostname!=="192.192.1.91"||url.pathname!=="/webpacs/2dimage/"||!/^\d{8,}$/.test(url.searchParams.get("checkserialnum")||""))throw Error("影像地址不符合院内 PACS 规则");await shell.openExternal(url.href);return true});
ipcMain.handle("emr:open",async(_event,patientId)=>{const id=String(patientId||"").trim().toUpperCase();if(!/^(?:M[\w-]+|\d{6})$/i.test(id))throw Error("当前患者登记号无效");const configured=String(process.env.EMR_WEB_BASE||"http://132.147.100.33/EMR/emrviewdoctor/html/index.html").trim(),url=new URL(configured);if(url.protocol!=="http:"||url.hostname!=="132.147.100.33"||!url.pathname.toLowerCase().startsWith("/emr/emrviewdoctor/"))throw Error("EMR 地址不符合院内系统规则");if(!/\/html\/index\.html$/i.test(url.pathname))url.pathname=`${url.pathname.replace(/\/$/,"")}/html/index.html`.replace(/\/html\/html\//i,"/html/");if(!emrWindow||emrWindow.isDestroyed()){emrWindow=new BrowserWindow({width:1400,height:900,minWidth:1000,minHeight:650,show:false,title:"EMR 患者全息视图",webPreferences:{partition:"persist:residentview-emr",contextIsolation:true,nodeIntegration:false,sandbox:true}});emrWindow.removeMenu();emrWindow.on("closed",()=>{emrWindow=null});}else{emrWindow.hide();}await emrWindow.loadURL(url.href);await emrWindow.webContents.executeJavaScript(`sessionStorage.setItem("PATHosPatientID",${JSON.stringify(id)});sessionStorage.removeItem("hosPatientId");`,true);await emrWindow.loadURL(url.href);emrWindow.show();emrWindow.focus();return true});
ipcMain.handle("schedule:open",async(_event,value)=>{const url=new URL(String(value||""));if(url.protocol!=="http:"||url.hostname!=="172.27.105.32"||url.port!=="8080"||!url.hash.startsWith("#/clinicsche?")||!/[?&]sick_id=(?:M[\w-]+|\d{6})(?:&|$)/i.test(url.hash))throw Error("预约地址不符合院内预约系统规则");await shell.openExternal(url.href);return true});
ipcMain.handle("app:info", () => ({ version:app.getVersion(), edition:process.versions.electron.startsWith("22.")?"Win7 Legacy":"", inheritedCredentials:Object.keys(inheritedCredentials).length>0 || (hadSecretsBeforeLaunch && Object.keys(inheritedSecrets).length>0), inheritedConfig:hadConfigBeforeLaunch, migratedFiles }));

function createWindow() {
  mainWindow = new BrowserWindow({ width: 1400, height: 900, minWidth: 1000, minHeight: 650, title: "ResidentView｜住院患者看板", webPreferences: { preload:path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  mainWindow.removeMenu();
  mainWindow.on("close",event=>{if(!quitting){event.preventDefault();mainWindow.hide();}});
  mainWindow.loadURL(`http://127.0.0.1:${process.env.PORT}`).catch(err => dialog.showErrorBox("ResidentView 启动失败", err.message));
  app.setLoginItemSettings({openAtLogin:true,path:process.execPath});
  try{tray=new Tray(process.execPath);tray.setToolTip("ResidentView 远程代理运行中");tray.setContextMenu(Menu.buildFromTemplate([{label:"打开 ResidentView",click:()=>mainWindow.show()},{type:"separator"},{label:"退出",click:()=>{quitting=true;app.quit();}}]));tray.on("double-click",()=>mainWindow.show());}catch{}
}
app.whenReady().then(()=>{const legacySecretValues=Object.fromEntries(secretKeys.map(key=>[key,inheritedSecrets[key]||inheritedCredentials[key]||process.env[key]||""]).filter(([,value])=>value));if(Object.keys(legacySecretValues).length){writeSecrets(legacySecretValues);writeCredentials({...parseCredentials(configFile),...inheritedSecrets,...inheritedCredentials,...legacySecretValues});}residentServer=require("./server");createWindow();}).catch(error=>dialog.showErrorBox("ResidentView 启动失败",error.message));
app.on("before-quit",()=>{quitting=true});
app.on("activate",()=>mainWindow?.show());
