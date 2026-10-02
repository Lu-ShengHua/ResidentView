"use strict";
const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, Menu, Tray, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const fetch = globalThis.fetch || require("./compat-fetch");
const crypto = require("crypto");
const QRCode = require("qrcode");
const { migrateLegacy } = require("./legacy-migration");
const { isEmrPatientPage, createEmrContext } = require("./shared/emr-session");
const { presentEmrWindow } = require("./shared/emr-window");
const { readUiPreferences } = require("./shared/ui-preferences");

let mainWindow=null,emrWindow=null,petWindow=null,tray=null,quitting=false,emrLaunchContext={};
let emrOpening=false,emrContextReady=false;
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
const publicKeys = ["CMIS_API_BASE", "CMIS_WARD_CODE", "CMIS_WARD_LABEL", "CMIS_HOSPITAL_CODE", "CMIS_SECONDARY_WARD_CODE", "CMIS_SECONDARY_WARD_LABEL", "EMR_WEB_BASE", "EMR_API_BASE", "EMR_DC_API_BASE", "INPATIENT_EMR_BASE", "PRI_LAB_BASE", "EMR_BUSINESS_FIELD_CODE", "EMR_SYSTEM_CODE", "EMR_ROLE", "HOSPITAL_NO", "NEUROSURGERY_DEPT_CODE", "SCHEDULE_API_BASE", "SCHEDULE_USER_ID", "SCHEDULE_USER_NAME", "REMOTE_ENABLED", "REMOTE_ALLOW_REFRESH", "RELAY_AGENT_URL", "RELAY_MOBILE_URL", "RELAY_AGENT_ID", "RELAY_CA_PATH", "RELAY_CLIENT_CERT_PATH", "RELAY_CLIENT_KEY_PATH", "REMOTE_KEY_VERSION", "UI_CLOSE_DIRECT", "UI_START_AT_LOGIN", "UI_DESKTOP_PET", "UI_ALERT_METRICS"];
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
function uiPreferences() { return readUiPreferences(process.env); }
function showMainWindow(openResults=false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (openResults) mainWindow.webContents.send("results:open");
}
function createPetWindow() {
  if (petWindow && !petWindow.isDestroyed()) return petWindow;
  const workArea=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  petWindow=new BrowserWindow({
    width:352,height:110,x:workArea.x+workArea.width-368,y:workArea.y+workArea.height-126,
    frame:false,transparent:true,resizable:false,alwaysOnTop:true,skipTaskbar:true,show:false,
    title:"ResidentView 悬浮助手",
    webPreferences:{preload:path.join(__dirname,"pet-preload.js"),contextIsolation:true,nodeIntegration:false,sandbox:true}
  });
  petWindow.setAlwaysOnTop(true,"floating");
  petWindow.loadURL(`http://127.0.0.1:${process.env.PORT}/pet.html`).catch(()=>{});
  petWindow.once("ready-to-show",()=>petWindow?.showInactive());
  petWindow.on("closed",()=>{petWindow=null});
  return petWindow;
}
function applyUiPreferences() {
  const preferences=uiPreferences();
  app.setLoginItemSettings({openAtLogin:preferences.startAtLogin,path:process.execPath});
  if(preferences.desktopPet)createPetWindow();
  else if(petWindow&&!petWindow.isDestroyed())petWindow.destroy();
  return preferences;
}
async function localPatientApi(pathname,method="GET") {
  const response=await fetch(`http://127.0.0.1:${process.env.PORT}${pathname}`,{method,headers:{"Content-Type":"application/json"}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||`请求失败（${response.status}）`);
  return data;
}
function isPetSender(event){return petWindow&&!petWindow.isDestroyed()&&event.sender===petWindow.webContents&&event.senderFrame===event.sender.mainFrame}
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
ipcMain.handle("settings:get", () => { const rootStatus=restoreRootCredentials(), persisted={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)}, secrets=readSecrets(), values={}; for(const key of credentialKeys) values[key]=persisted[key]??secrets[key]??process.env[key]??"";const interfacePreferences=readUiPreferences(values);values.UI_CLOSE_DIRECT=String(interfacePreferences.closeDirectly);values.UI_START_AT_LOGIN=String(interfacePreferences.startAtLogin);values.UI_DESKTOP_PET=String(interfacePreferences.desktopPet);return { values, credentialPath:credentialFile, rootCredentialSaved:rootStatus.saved, rootCredentialError:rootStatus.error, savedSecrets:Object.fromEntries(secretKeys.map(k => [k, Boolean(values[k])])), interfacePreferences, remoteStatus:residentServer.remoteAgent.getStatus() }; });
ipcMain.handle("settings:save", async (_event, values) => { const priorSecrets={...inheritedCredentials,...readSecrets()},all={...parseCredentials(credentialBackupFile),...parseCredentials(credentialFile)}; for(const key of publicKeys)if(values?.[key]!==undefined)all[key]=String(values[key]).trim();for(const key of secretKeys){const supplied=String(values?.[key]||"").trim();all[key]=supplied||priorSecrets[key]||"";}if(all.REMOTE_ENABLED==="true"&&!all.REMOTE_GROUP_KEY)all.REMOTE_GROUP_KEY=crypto.randomBytes(32).toString("base64");if(!all.REMOTE_KEY_VERSION)all.REMOTE_KEY_VERSION="1";for(const key of credentialKeys)process.env[key]=String(all[key]||"").trim();writeEnv(all);writeSecrets(all);let rootStatus=writeCredentials(all);let primaryWard="",secondaryWard="",primaryWardLabel="",secondaryWardLabel="",wardWarning="";try{const primary=await resolveCmisWard(process.env.CMIS_USERNAME),secondary=process.env.CMIS_SECONDARY_USERNAME?await resolveCmisWard(process.env.CMIS_SECONDARY_USERNAME):{ward:"",label:""};primaryWard=primary.ward;primaryWardLabel=primary.label;secondaryWard=secondary.ward;secondaryWardLabel=secondary.label;writeEnv({CMIS_WARD_CODE:primaryWard,CMIS_WARD_LABEL:primaryWardLabel,CMIS_SECONDARY_WARD_CODE:secondaryWard,CMIS_SECONDARY_WARD_LABEL:secondaryWardLabel});Object.assign(all,{CMIS_WARD_CODE:primaryWard,CMIS_WARD_LABEL:primaryWardLabel,CMIS_SECONDARY_WARD_CODE:secondaryWard,CMIS_SECONDARY_WARD_LABEL:secondaryWardLabel});if(!rootStatus.elevated)rootStatus=writeCredentials(all);}catch(error){wardWarning=error.message;}process.env.RESIDENTVIEW_AUTH_REVISION=String(Date.now());residentServer.remoteAgent.reconfigure();const interfacePreferences=applyUiPreferences();return {ok:true,verified:true,rootCredentialSaved:rootStatus.saved,rootCredentialElevated:rootStatus.elevated,rootCredentialPath:credentialFile,rootCredentialError:rootStatus.error,savedSecrets:secretKeys.filter(key=>Boolean(all[key])),resolvedWards:{primary:primaryWard,secondary:secondaryWard},resolvedWardLabels:{primary:primaryWardLabel,secondary:secondaryWardLabel},wardWarning,interfacePreferences,remoteStatus:residentServer.remoteAgent.getStatus()};});
ipcMain.handle("remote:status",()=>residentServer.remoteAgent.getStatus());
ipcMain.handle("remote:test",()=>residentServer.remoteAgent.testConnection());
ipcMain.handle("remote:upload",()=>residentServer.remoteAgent.uploadSnapshot("manual"));
ipcMain.handle("remote:pairing",async()=>{const pairing=await residentServer.remoteAgent.createPairing();return {...pairing,qrDataUrl:await QRCode.toDataURL(JSON.stringify(pairing),{errorCorrectionLevel:"M",margin:1,width:440})};});
ipcMain.handle("remote:devices",()=>residentServer.remoteAgent.listDevices());
ipcMain.handle("remote:revoke",async(_event,deviceId)=>{const result=await residentServer.remoteAgent.revokeDevice(deviceId);const all={...readSecrets(),REMOTE_GROUP_KEY:result.rotatedKey};process.env.REMOTE_GROUP_KEY=result.rotatedKey;writeSecrets(all);writeEnv({REMOTE_KEY_VERSION:String(result.keyVersion)});await residentServer.remoteAgent.uploadSnapshot("key-rotation");return result;});
ipcMain.handle("logs:open", async () => { const logs = path.join(dataDir, "logs"); fs.mkdirSync(logs, { recursive:true }); return shell.openPath(logs); });
ipcMain.handle("pacs:open",async(_event,value)=>{const url=new URL(String(value||""));if(url.protocol!=="http:"||url.hostname!=="192.192.1.91"||url.pathname!=="/webpacs/2dimage/"||!/^\d{8,}$/.test(url.searchParams.get("checkserialnum")||""))throw Error("影像地址不符合院内 PACS 规则");await shell.openExternal(url.href);return true});
function logEmrOpen(event, details = {}) {
  try {
    const directory = path.join(dataDir, "logs");
    fs.mkdirSync(directory, {recursive:true});
    fs.appendFileSync(path.join(directory, "emr-window.log"), JSON.stringify({time:new Date().toISOString(),event,...details})+"\n");
  } catch {}
}
function isEmrSender(event) {
  return emrWindow && !emrWindow.isDestroyed() && event.sender === emrWindow.webContents && event.senderFrame === event.sender.mainFrame && isEmrPatientPage(event.senderFrame.url);
}
ipcMain.on("emr:launch-context",event=>{event.returnValue=isEmrSender(event)?emrLaunchContext:{}});
ipcMain.on("emr:context-ready",event=>{if(isEmrSender(event)){emrContextReady=true;logEmrOpen("context_ready")}});
ipcMain.on("emr:context-failed",event=>{if(isEmrSender(event)){emrContextReady=false;logEmrOpen("context_failed")}});
ipcMain.handle("emr:open",async(event,patientId)=>{
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame) throw Error("EMR 打开请求来源无效");
  if (emrOpening) throw Error("正在打开 EMR，请稍候再试");
  emrOpening=true;
  let phase="authorization";
  try {
    logEmrOpen("open_started");
    const context=await createEmrContext(patientId,process.env,force=>residentServer.emrToken(force));
    logEmrOpen("authorization_ready",{hasRole:Boolean(context.role),hasSystem:Boolean(context.systemCode)});
    emrLaunchContext=context;
    emrContextReady=false;
    phase="navigation";
    if(!emrWindow||emrWindow.isDestroyed()){
      emrWindow=new BrowserWindow({width:1400,height:900,minWidth:1000,minHeight:650,show:false,title:"EMR 患者全息视图",webPreferences:{preload:path.join(__dirname,"emr-preload.js"),partition:"persist:residentview-emr",contextIsolation:true,nodeIntegration:false,sandbox:true}});
      emrWindow.removeMenu();
      emrWindow.on("closed",()=>{emrWindow=null;emrLaunchContext={};emrContextReady=false});
      emrWindow.webContents.on("preload-error",()=>logEmrOpen("preload_failed"));
      emrWindow.webContents.on("did-fail-load",(_event,code,_description,_url,isMainFrame)=>{if(code!==-3)logEmrOpen("load_failed",{code,isMainFrame})});
      emrWindow.webContents.on("did-navigate",(_event,url)=>{logEmrOpen("navigation",{patientPage:isEmrPatientPage(url),loginPage:/\/login\//i.test(new URL(url).pathname)})});
      emrWindow.webContents.session.webRequest.onCompleted({urls:["http://132.147.100.33/*"]},details=>{
        if(details.statusCode>=400)logEmrOpen("http_failure",{status:details.statusCode,resourceType:details.resourceType});
      });
    }else{emrWindow.hide()}
    try { await emrWindow.loadURL(context.url); }
    catch(error){if(error?.code!==-3&&!/ERR_ABORTED|\(-3\)/.test(String(error?.message||error)))throw error}
    if(!emrWindow||emrWindow.isDestroyed())throw Error("EMR 窗口已关闭，请重新打开");
    presentEmrWindow(emrWindow);
    if(!isEmrPatientPage(emrWindow.webContents.getURL())||!emrContextReady)throw Error("EMR 未完成患者页面登录，请查看 emr-window.log");
    logEmrOpen("patient_page_loaded");
    return true;
  } catch(error) {
    logEmrOpen("open_failed",{phase});
    throw Error(phase==="authorization" ? "EMR 网页授权失败，请检查 EMR 凭据和网络，并查看本地日志" : "EMR 患者页面未能正常打开，请查看 emr-window.log");
  } finally { emrOpening=false; }
});
ipcMain.handle("schedule:open",async(_event,value)=>{const url=new URL(String(value||""));if(url.protocol!=="http:"||url.hostname!=="172.27.105.32"||url.port!=="8080"||!url.hash.startsWith("#/clinicsche?")||!/[?&]sick_id=(?:M[\w-]+|\d{5,12})(?:&|$)/i.test(url.hash))throw Error("预约地址不符合院内预约系统规则");await shell.openExternal(url.href);return true});
ipcMain.handle("pet:patients",event=>{if(!isPetSender(event))throw Error("桌面宠物请求来源无效");return localPatientApi("/api/patients")});
ipcMain.handle("pet:refresh",async event=>{if(!isPetSender(event))throw Error("桌面宠物请求来源无效");const data=await localPatientApi("/api/refresh","POST");if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send("patients:updated",data);return data});
ipcMain.handle("pet:open-main",(event,section)=>{if(!isPetSender(event))throw Error("桌面宠物请求来源无效");showMainWindow(section==="results");return true});
ipcMain.handle("pet:set-compact",(event,compact)=>{
  if(!isPetSender(event)||typeof compact!=="boolean")throw Error("悬浮助手请求来源无效");
  const bounds=petWindow.getBounds(),area=screen.getDisplayMatching(bounds).workArea;
  const width=compact?188:352,height=compact?58:110;
  const x=Math.max(area.x,Math.min(area.x+area.width-width,bounds.x+bounds.width-width));
  const y=Math.max(area.y,Math.min(area.y+area.height-height,bounds.y+bounds.height-height));
  petWindow.setBounds({x,y,width,height});return true;
});
ipcMain.handle("app:info", () => ({ version:app.getVersion(), edition:process.versions.electron.startsWith("22.")?"Win7 Legacy":"", inheritedCredentials:Object.keys(inheritedCredentials).length>0 || (hadSecretsBeforeLaunch && Object.keys(inheritedSecrets).length>0), inheritedConfig:hadConfigBeforeLaunch, migratedFiles }));

function createWindow() {
  mainWindow = new BrowserWindow({ width: 1400, height: 900, minWidth: 1000, minHeight: 650, title: "ResidentView｜住院患者看板", webPreferences: { preload:path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  mainWindow.removeMenu();
  mainWindow.on("close",event=>{if(quitting)return;if(uiPreferences().closeDirectly){quitting=true;app.quit();return}event.preventDefault();mainWindow.hide();});
  mainWindow.loadURL(`http://127.0.0.1:${process.env.PORT}`).catch(err => dialog.showErrorBox("ResidentView 启动失败", err.message));
  applyUiPreferences();
  try{tray=new Tray(process.execPath);tray.setToolTip("ResidentView");tray.setContextMenu(Menu.buildFromTemplate([{label:"打开 ResidentView",click:()=>showMainWindow()},{type:"separator"},{label:"退出",click:()=>{quitting=true;app.quit();}}]));tray.on("double-click",()=>showMainWindow());}catch{}
}
app.whenReady().then(()=>{const legacySecretValues=Object.fromEntries(secretKeys.map(key=>[key,inheritedSecrets[key]||inheritedCredentials[key]||process.env[key]||""]).filter(([,value])=>value));if(Object.keys(legacySecretValues).length){writeSecrets(legacySecretValues);writeCredentials({...parseCredentials(configFile),...inheritedSecrets,...inheritedCredentials,...legacySecretValues});}residentServer=require("./server");createWindow();}).catch(error=>dialog.showErrorBox("ResidentView 启动失败",error.message));
app.on("before-quit",()=>{quitting=true});
app.on("activate",()=>mainWindow?.show());
