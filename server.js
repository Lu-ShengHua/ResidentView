"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const fetch = globalThis.fetch || require("./compat-fetch");

loadEnv();
const PORT = Number(process.env.PORT || 3100);
const DEMO = process.env.DEMO_MODE !== "false";
const publicDir = path.join(__dirname, "public");
const stateFile = path.join(process.env.RESIDENTVIEW_DATA_DIR || __dirname, "data.json");
const logDir = path.join(process.env.RESIDENTVIEW_DATA_DIR || __dirname, "logs");
const logFile = path.join(logDir, "residentview.log");
let patients = readState();
let tokenCache = { value: null, expiresAt: 0, revision: "" };
let scheduleTokenCache = { value: null, expiresAt: 0, revision: "" };

function log(level, event, detail = {}) {
  try { fs.mkdirSync(logDir, { recursive:true }); const entry={time:new Date().toISOString(),level,event,...detail}; fs.appendFileSync(logFile, JSON.stringify(entry)+"\n", "utf8"); } catch { /* 日志写入失败不影响只读查询 */ }
}
async function safeFetch(operation, url, options) {
  try { return await fetch(url, options); } catch (error) { const target = new URL(url); const cause=error.cause || {}; log("error", "network_failure", {operation, target:`${target.protocol}//${target.host}${target.pathname}`, code:cause.code || "", message:error.message}); throw Error(`${operation} 网络连接失败；请查看本机日志 residentview.log`); }
}

function loadEnv() {
  const p = path.join(process.env.RESIDENTVIEW_DATA_DIR || __dirname, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
function readState() { try { return JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch { return []; } }
function saveState() { fs.writeFileSync(stateFile, JSON.stringify(patients, null, 2)); }
function json(res, status, body) { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); }
function text(res, status, body, type) { res.writeHead(status, { "Content-Type": type }); res.end(body); }
function body(req) { return new Promise((resolve, reject) => { let s=""; req.on("data", c => { s += c; if (s.length > 1e6) reject(Error("Request too large")); }); req.on("end", () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(Error("Invalid JSON")); } }); }); }
function validPatientId(value) { return /^(?:M[\w-]+|\d{6})$/i.test(String(value || "").trim()); }

async function emrToken() {
  // Token 仅在本进程内存中缓存；默认于服务器声明到期前 5 分钟自动续取。
  const revision = process.env.RESIDENTVIEW_AUTH_REVISION || "0";
  if (tokenCache.value && tokenCache.revision === revision && Date.now() < tokenCache.expiresAt) return tokenCache.value;
  requireConfig(["EMR_API_BASE","EMR_USERNAME","EMR_PASSWORD"]);
  if (!process.env.EMR_AUTHORIZATION_BASIC) requireConfig(["EMR_OAUTH_CLIENT_ID","EMR_OAUTH_CLIENT_SECRET"]);
  const suppliedBasic = (process.env.EMR_AUTHORIZATION_BASIC || "").trim();
  const basic = suppliedBasic ? (suppliedBasic.toLowerCase().startsWith("basic ") ? suppliedBasic : `Basic ${suppliedBasic}`) : `Basic ${Buffer.from(`${process.env.EMR_OAUTH_CLIENT_ID}:${process.env.EMR_OAUTH_CLIENT_SECRET}`).toString("base64")}`;
  const form = new URLSearchParams({ grant_type:"password", username:process.env.EMR_USERNAME, password:process.env.EMR_PASSWORD, role:process.env.EMR_ROLE || "" });
  const r = await safeFetch("EMR 授权", `${process.env.EMR_API_BASE}/oauth/token`, { method:"POST", headers:{ Authorization:basic, "Content-Type":"application/x-www-form-urlencoded" }, body:form });
  if (!r.ok) throw Error(`EMR 授权失败（${r.status}）`);
  const d = await r.json();
  if (!d.access_token) throw Error("EMR 授权响应中未包含 access_token");
  tokenCache = { value:d.access_token, expiresAt:Date.now() + Math.max(60, Number(d.expires_in || 86400) - 300) * 1000, revision };
  return tokenCache.value;
}
function requireConfig(keys) { const missing = keys.filter(k => !process.env[k]); if (missing.length) throw Error(`缺少内网配置：${missing.join(", ")}`); }
async function emrPost(token, code, data) {
  const form = new URLSearchParams({ params:JSON.stringify({data, page:1, rows:100}), page:"1", rows:"100" });
  const root = process.env.EMR_DC_API_BASE || `${process.env.EMR_API_BASE}/dc`;
  let r = await safeFetch(`EMR ${code} 查询`, `${root}/${code}`, { method:"POST", headers:{ Authorization:`Bearer ${token}`, "Content-Type":"application/x-www-form-urlencoded" }, body:form });
  // 令牌被服务端提前撤销时，丢弃内存缓存、立即重新获取并重试一次只读查询。
  if (r.status === 401) { tokenCache = { value:null, expiresAt:0, revision:"" }; log("warn", "emr_401_retry", {operation:`EMR ${code} 查询`}); token = await emrToken(); r = await safeFetch(`EMR ${code} 重试`, `${root}/${code}`, { method:"POST", headers:{ Authorization:`Bearer ${token}`, "Content-Type":"application/x-www-form-urlencoded" }, body:form }); }
  if (!r.ok) throw Error(`EMR ${code} 查询失败（${r.status}）`); return r.json();
}
function rows(d) { return d.rows || d.data?.rows || d.data || d.result || []; }

// These appointment-service integration parameters are public by hospital
// policy. Runtime account tokens are still obtained dynamically and never
// written into source control.
const SCHEDULE_APP_ID = process.env.SCHEDULE_APP_ID || "2020052618320520720";
const SCHEDULE_LICENSE = process.env.SCHEDULE_LICENSE || "pfctC7FKwtlMvarF6Ew4jwg7RawhV19FkOfj-nY_SDRLzAIEfh7US-d19fXq_gMS3ycXtWzMlAXB6TmCPil2zLhv0KDSxqw3D";
const SCHEDULE_AES_KEY = process.env.SCHEDULE_AES_KEY || "1472583690ABCDEF";
const SCHEDULE_AES_IV = process.env.SCHEDULE_AES_IV || "0102030405060708";
const SCHEDULE_RSA_PUBLIC = process.env.SCHEDULE_RSA_PUBLIC || "MFwwDQYJKoZIhvcNAQEBBQADSwAwSAJBAIVwAZ2E+O7qVmGPrBrVFVfe93V1bkLrV9LTbEA0tqPLgZzg/BPYQs0j02LZZ9+E6Zdj77iw1i37t6mNx5Xih4ECAwEAAQ==";
const SCHEDULE_RSA_PRIVATE = process.env.SCHEDULE_RSA_PRIVATE || "MIIBVAIBADANBgkqhkiG9w0BAQEFAASCAT4wggE6AgEAAkEAjoS58XGU1pP+SEiJPxe9tjNiTE3orbr5I2fHtWp64p5Xsa14Yw5apqIaBNL6ot7B+FMCN7514vQhdFOs+kKvKQIDAQABAkB08eJmhc4dGYlRpPvB4uhQJu/lLxTb4g3niJQugDZf11aF2R7pBEl3zPDkXbw9KE+DbvIA5U0IkzRpZg46nIAFAiEAy1WTzlY3qxrr+ioeQneFMQW6rJQ6VqRYdelJ5JpKttMCIQCzbqc5tD3sFVUm3DPVXsE68B4SNCPt0puW1481foz8kwIgI1HiMt1XHim3A+V9DB6mzDUqj//Pgm1Z0GGNrGAAynECIGqtuxZ/puEZvcqg2OBeuZuE7xv7i/D1ajPAbRBs8P2pAiEAwAzXmWWOiQVU7YRx5xF+efmysrui5V9Unn8WT9rKX/A=";
function requireScheduleConfig(keys=["SCHEDULE_APP_ID","SCHEDULE_LICENSE","SCHEDULE_AES_KEY","SCHEDULE_AES_IV","SCHEDULE_RSA_PUBLIC","SCHEDULE_RSA_PRIVATE"]) { requireConfig(keys); }

function schedulePem(type, value) {
  const label=type === "public" ? "PUBLIC KEY" : "PRIVATE KEY";
  return `-----BEGIN ${label}-----\n${String(value).match(/.{1,64}/g).join("\n")}\n-----END ${label}-----`;
}
function scheduleEnvelope(data) {
  requireScheduleConfig();
  const cipher=crypto.createCipheriv("aes-128-cbc",Buffer.from(SCHEDULE_AES_KEY,"utf8"),Buffer.from(SCHEDULE_AES_IV,"utf8"));
  const encryptData=Buffer.concat([cipher.update(JSON.stringify(data),"utf8"),cipher.final()]).toString("hex").toUpperCase();
  const aesKey=crypto.publicEncrypt({key:schedulePem("public",SCHEDULE_RSA_PUBLIC),padding:crypto.constants.RSA_PKCS1_PADDING},Buffer.from(SCHEDULE_AES_KEY,"utf8")).toString("base64");
  const nonceStr=crypto.randomBytes(16).toString("hex"),timestamp=String(Date.now());
  const content=`aesKey=${aesKey}&content=${encryptData}&nonceStr=${nonceStr}&timestamp=${timestamp}`;
  const sign=crypto.createHmac("sha256",aesKey).update(content,"utf8").digest("hex").toUpperCase();
  return {sign,signType:"SHA256",aesKey,nonceStr,timestamp,encryptType:"AES",encryptData};
}
function scheduleDecrypt(raw) {
  requireScheduleConfig();
  const encrypted=raw?.encrypt || raw?.data?.encrypt || (raw?.encryptData ? raw : null);
  if(!encrypted?.encryptData)return raw?.data ?? raw;
  let key=SCHEDULE_AES_KEY;
  if(encrypted.aesKey){
    key=crypto.privateDecrypt({key:schedulePem("private",SCHEDULE_RSA_PRIVATE),padding:crypto.constants.RSA_PKCS1_PADDING},Buffer.from(encrypted.aesKey,"base64")).toString("utf8");
  }
  const decipher=crypto.createDecipheriv("aes-128-cbc",Buffer.from(key,"utf8"),Buffer.from(SCHEDULE_AES_IV,"utf8"));
  const plain=Buffer.concat([decipher.update(Buffer.from(encrypted.encryptData,"hex")),decipher.final()]).toString("utf8");
  return JSON.parse(plain);
}
async function schedulePost(pathname,data,token="") {
  const base=String(process.env.SCHEDULE_API_BASE || "http://172.27.105.32:8080/scheduleApi").replace(/\/$/,"");
  const headers={"Content-Type":"application/json"};
  if(token){headers.token=token;headers.Authorization=token.startsWith("Bearer ")?token:`Bearer ${token}`;}
  const response=await safeFetch("检查预约查询",`${base}${pathname}`,{method:"POST",headers,body:JSON.stringify(scheduleEnvelope(data))});
  const raw=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(`检查预约查询失败（${response.status}）`);
  return scheduleDecrypt(raw);
}
function deepValue(object,names) {
  if(object===null||object===undefined)return "";
  if(typeof object!=="object")return "";
  for(const name of names)if(object[name]!==undefined&&object[name]!==null&&String(object[name]).trim())return object[name];
  for(const value of Object.values(object)){const found=deepValue(value,names);if(found)return found;}
  return "";
}
async function scheduleToken() {
  const revision=process.env.RESIDENTVIEW_AUTH_REVISION || "0";
  if(scheduleTokenCache.value&&scheduleTokenCache.revision===revision&&Date.now()<scheduleTokenCache.expiresAt)return scheduleTokenCache.value;
  const userId=process.env.SCHEDULE_USER_ID || "Y05275", userName=process.env.SCHEDULE_USER_NAME || "卢盛华";
  const result=await schedulePost("/getToken",{userId,userName,staffNo:userId,appId:SCHEDULE_APP_ID,license:SCHEDULE_LICENSE});
  const token=String(typeof result==="string"?result:deepValue(result,["token","accessToken","access_token"])).trim();
  if(!token)throw Error("检查预约授权未返回 token");
  let expiresAt=Date.now()+23*3600e3;
  try{const payload=JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));if(Number(payload.exp))expiresAt=Math.min(expiresAt,Number(payload.exp)*1000-300000);}catch{}
  scheduleTokenCache={value:token,expiresAt,revision};
  return token;
}
function scheduleRows(payload) {
  if(Array.isArray(payload))return payload;
  if(!payload||typeof payload!=="object")return [];
  for(const key of ["rows","list","records","applyList","result","data"]){const value=payload[key];if(Array.isArray(value))return value;const nested=scheduleRows(value);if(nested.length)return nested;}
  return [];
}
function dateOnly(value) {
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return "";
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
async function scheduleAppointments(sickId,admission) {
  if(!sickId)return [];
  const token=await scheduleToken(),now=Date.now(),start=Date.parse(admission);
  const reqDateStart=dateOnly(Number.isFinite(start)?start-30*864e5:now-365*864e5),reqDateEnd=dateOnly(now);
  // examApplyList defaults to current appointments.  The same endpoint with
  // historyFlag=2 returns completed appointments, whose reports may not have
  // reached EMR yet.  Preserve both sets so "已做，结果未出" is not mistaken for
  // "未预约" after a patient has completed the examination.
  const query={sickId:String(sickId),examClass:"超声,CT,泌尿外科,磁共振,放射,肺功能,心电图,老年医学,超声心动",reqDateStart,reqDateEnd,encrypt:true};
  const results=await Promise.allSettled([
    schedulePost("/schedule/patient/examApplyList",query,token),
    schedulePost("/schedule/patient/examApplyList",{...query,historyFlag:"2"},token)
  ]);
  const successful=results.filter(result=>result.status==="fulfilled");
  if(!successful.length)throw results[0].reason;
  const groups=successful.map(result=>scheduleRows(result.value));
  const unique=new Map();for(const item of groups.flat()){const key=[item.applyNo,item.mergeNo,item.orderNo,item.itemNameStr,item.scheduleDate,item.scheduleApm].filter(Boolean).join("|")||JSON.stringify(item);unique.set(key,item);}
  log("info","schedule_summary",{sickId:String(sickId),currentAppointmentCount:groups[0]?.length||0,historyAppointmentCount:groups[1]?.length||0,appointmentCount:unique.size});
  return [...unique.values()];
}
function imagingResultText(item) {
  return ["diagnoseComments","examConclusion","examDiagnosis","examResult","reportResult","reportText","impression","findings","result","text","reportContent"].map(key=>item?.[key]).find(value=>value!==undefined&&value!==null&&String(value).trim()&&!/^(?:null|undefined|--|暂无)$/i.test(String(value).trim())) || "";
}
function appointmentItems(items) {
  const result=[];for(const parent of items||[]){result.push(parent);let children=parent.items||parent.itemList||parent.examItems;try{if(typeof children==="string")children=JSON.parse(children)}catch{}if(Array.isArray(children))for(const child of children)result.push({...parent,...child,items:undefined,itemList:undefined,examItems:undefined});}return result;
}
function normalizeMatchText(value){
  let text=String(value||"").toUpperCase().replace(/[\s\-—_（）()、，,。.:：/\\]/g,"").replace(/检查|摄影|扫描/g,"").replace(/头颅|颅脑/g,"头部");
  // Put the modality at the end so “头部CT平扫” and “CT头部外伤平扫”
  // have the same primary ordering before their similarity is compared.
  const modality=/MRI|MR/.test(text)?"MR":/CT/.test(text)?"CT":/超声/.test(text)?"超声":/心电图/.test(text)?"心电图":"";
  if(modality)text=text.replace(/MRI|MR|CT|超声|心电图/g,"").replace(/M+$/g,"")+modality;
  return text;
}
function subsequenceSimilarity(left,right){
  const a=String(left||""),b=String(right||"");if(!a||!b)return 0;
  const row=Array(b.length+1).fill(0);
  for(let i=1;i<=a.length;i++){let diagonal=0;for(let j=1;j<=b.length;j++){const prior=row[j];row[j]=a[i-1]===b[j-1]?diagonal+1:Math.max(row[j],row[j-1]);diagonal=prior;}}
  return row[b.length]/Math.min(a.length,b.length);
}
function appointmentForImaging(imaging,appointments) {
  const flat=appointmentItems(appointments),idFields=["applyNo","examApplyNo","reqNo","orderNo","examOrderNo","ordNo","requisitionNo","mergeNo"],ids=new Set(idFields.map(key=>imaging?.[key]).filter(Boolean).map(String));
  if(ids.size){const exact=flat.find(item=>idFields.some(key=>item?.[key]!==undefined&&ids.has(String(item[key]))));if(exact)return exact;}
  const target=normalizeMatchText(imaging?.examItemName||imaging?.itemName||imaging?.examName||imaging?.orderName||imaging?.title);if(target.length<2)return null;
  const matches=flat.map(item=>{const name=normalizeMatchText(item.itemName||item.itemNameStr||item.examItemName||item.examName||item.items);return {item,name,score:name.length>=2?(name.includes(target)||target.includes(name)?1:subsequenceSimilarity(target,name)):0};}).filter(candidate=>candidate.score>=.8);
  if(matches.length<2)return matches[0]?.item||null;
  const sourceTime=Date.parse(imaging?.reqDate||imaging?.orderDate||imaging?.examApplyDate||imaging?.examRptDate||"");
  return matches.sort((a,b)=>{if(b.score!==a.score)return b.score-a.score;const at=Date.parse(a.item.reqDate||a.item.scheduleDate||0),bt=Date.parse(b.item.reqDate||b.item.scheduleDate||0);return Number.isFinite(sourceTime)?Math.abs(at-sourceTime)-Math.abs(bt-sourceTime):bt-at;})[0].item;
}
function scheduleAppointmentDeadline(appointment) {
  const day=String(appointment?.scheduleDate||appointment?.appointmentDate||"").match(/\d{4}[-/]\d{1,2}[-/]\d{1,2}/)?.[0]?.replace(/\//g,"-");if(!day)return NaN;
  const slot=String(appointment?.scheduleApm||appointment?.scheduleTime||appointment?.timeSlot||"").trim();
  const times=[...slot.matchAll(/(\d{1,2}):(\d{2})/g)].map(match=>[Number(match[1]),Number(match[2])]);let hour=23,minute=59;
  if(times.length)[hour,minute]=times[times.length-1];else if(/上午|早/.test(slot)){hour=12;minute=0}else if(/下午/.test(slot)){hour=18;minute=0}else if(/夜|晚/.test(slot)){hour=23;minute=59}
  return new Date(`${day}T${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}:00+08:00`).getTime();
}
function enrichImagingAppointments(imaging,appointments,now=Date.now()) {
  return (imaging||[]).map(item=>{if(imagingResultText(item))return item;const appointment=appointmentForImaging(item,appointments);if(!appointment)return {...item,pendingResultStatus:"未预约",appointmentMatched:false};const appointmentDate=appointment.scheduleDate||appointment.appointmentDate||"",appointmentApm=appointment.scheduleApm||appointment.scheduleTime||appointment.timeSlot||"",deadline=scheduleAppointmentDeadline(appointment),time=[appointmentDate,appointmentApm].filter(Boolean).join(" ");return {...item,appointmentMatched:true,appointmentDate,appointmentApm,scheduleStatus:appointment.scheduleStatus||appointment.status||"",pendingResultStatus:Number.isFinite(deadline)&&now>deadline?"已做，结果未出":`已预约，时间${time||"待定"}`};});
}
async function livePatient(mrn, previous) {
  const token = await emrToken(), base = { businessFieldCode:process.env.EMR_BUSINESS_FIELD_CODE, hosPatRegNo:mrn };
  const found = rows(await emrPost(token, "MES0031", {...base, patientInfo:{}}))[0]; if (!found) throw Error("未找到该患者");
  const encounters = rows(await emrPost(token, "MES0002", {...base, hdcPatientId:found.hdcPatientId}));
  // 医师可主管跨科室住院患者：只排除已出院记录，不再以“神经外科”或某一病区作为
  // 导入前置条件。MES0002 的当前住院次通常排在首位，优先选择未填写出院时间的住院次。
  const inpatientEncounters=encounters.filter(item=>{
    const code=String(item.encTypeCode || item.patientType || item.encType || item.visitType || item.encounterType || "").trim();
    const desc=String(item.encTypeDesc || item.patientTypeDesc || item.visitTypeDesc || "");
    const hisEncounter=String(item.hosEncId || "");
    return /^(?:I|IP|INPATIENT)$/i.test(code) || /住院|inpatient/i.test(desc) || /^M[\w-]+\|\d+$/i.test(hisEncounter);
  });
  const enc = inpatientEncounters.find(item => {
    const discharge=item.encEndDate || item.dischargeDate || item.outDate || item.leaveDate || "";
    const inpatient=/住院|inpatient|IP/i.test(String(item.patientType || item.encType || item.visitType || ""));
    return !discharge && (inpatient || item.hosEncId || item.hdcEncId);
  }) || inpatientEncounters[0];
  if (!enc) throw Error("未找到该患者的当前住院记录");
  const cmisVid = cmisVisitId(enc);
  const [vitals, nursingRecords, cmisPatient] = await Promise.all([
    cmisVitals({ pid:mrn, vid:cmisVid, ward:enc.wardCode || enc.encDeptCode || "", hospitalCode:process.env.EMR_BUSINESS_FIELD_CODE }).catch(error=>{log("warn","cmis_vitals_failed",{message:error.message});return [];}),
    cmisNursingRecords({ pid:mrn, vid:cmisVid }).catch(error=>{ log("warn","cmis_nursing_records_failed",{message:error.message}); return []; }),
    cmisPatientLocation({pid:mrn,vid:cmisVid,ward:enc.wardCode || enc.encDeptCode || "",hospitalCode:process.env.EMR_BUSINESS_FIELD_CODE}).catch(error=>{log("warn","cmis_patient_location_failed",{message:error.message});return {}})
  ]);
  const emrData = {...base, hdcPatientId:found.hdcPatientId, hdcEncId:enc.hdcEncId, hosEncId:enc.hosEncId};
  const [orders, imaging, labReports, notes] = await Promise.all([emrPost(token,"MES0005",emrData).catch(error=>{log("warn","orders_failed",{message:error.message});return {}}), emrPost(token,"MES0012",emrData).catch(error=>{log("warn","imaging_failed",{message:error.message});return {}}), emrPost(token,"MES0024",emrData).catch(error=>{log("warn","lab_report_list_failed",{message:error.message});return {}}), inpatientDocuments(mrn, enc).catch(error=>{log("error","inpatient_documents_failed",{message:error.message});return []})]);
  const labs = await emrLabDetails(token, emrData, rows(labReports));
  const currentVitals=vitals.filter(item=>item.metric!=="other"), currentNursing=[...vitals.filter(item=>item.metric==="other"),...nursingRecords];
  const cmisItems=[...currentVitals,...currentNursing], cmisWard=cmisPatient.cmisWard || cmisItems.find(item=>item.cmisWard)?.cmisWard || previous?.cmisWard || "", cmisBed=cmisPatient.cmisBed || cmisItems.find(item=>item.cmisBed)?.cmisBed || normalizeCmisBed(enc.bedNo) || previous?.cmisBed || "", cmisInpNo=cmisPatient.cmisInpNo || previous?.cmisInpNo || "", cmisWardCode=cmisPatient.cmisWardCode || previous?.cmisWardCode || "", diagnosis=enc.diagnoseInfo || found.diagnoseName || "—", primaryDiagnosis=firstAdmissionDiagnosis(notes,diagnosis) || previous?.primaryDiagnosis || "";
  // The scheduling system accepts the EMR registration number (M…|visit) as
  // its primary patient identifier. A CMIS six-digit case number may belong
  // to the same patient but can return a valid empty schedule response.
  const imagingRows=rows(imaging),schedulerPatientId=/^M[\w-]+$/i.test(mrn)?mrn:(cmisInpNo || normalizeCmisInpNo(found.inpNo,found.inpatientNo,found.medicalRecordNo,enc.inpNo,enc.inpatientNo,enc.hosPatRegNo) || (/^\d{6}$/.test(mrn)?mrn:""));
  let enrichedImaging=imagingRows;
  if(schedulerPatientId&&imagingRows.some(item=>!imagingResultText(item))){
    try{const appointments=await scheduleAppointments(schedulerPatientId,enc.encStartDate);enrichedImaging=enrichImagingAppointments(imagingRows,appointments);log("info","schedule_imaging_match_summary",{patientId:mrn,schedulerPatientId,emptyImagingCount:imagingRows.filter(item=>!imagingResultText(item)).length,appointmentCount:appointments.length,matchedCount:enrichedImaging.filter(item=>item.appointmentMatched).length,unmatchedCount:enrichedImaging.filter(item=>!imagingResultText(item)&&!item.appointmentMatched).length});}
    catch(error){log("warn","schedule_lookup_failed",{sickId:schedulerPatientId?"available":"missing",message:error.message});}
  }
  const fresh=normalize({ id:mrn, name:found.patientName || previous?.name || "未命名", bed:enc.bedNo || previous?.bed || "—", ward:enc.encDeptName || previous?.ward || "—", cmisWard, cmisBed, cmisInpNo, cmisWardCode, primaryDiagnosis, admission:enc.encStartDate || previous?.admission || "—", diagnosis, vitals:currentVitals, nursing:currentNursing, orders:splitOrders(rows(orders)), imaging:enrichedImaging, labs, notes, visible:previous?.visible!==false, discharged:Boolean(enc.encEndDate || enc.dischargeDate || enc.outDate || enc.leaveDate) });
  return mergePatientIncremental(previous,fresh);
}
function firstDiagnosisText(value){const text=htmlText(value).replace(/^(?:初步诊断|入院诊断)\s*[：:]?\s*/,"").trim();if(!text)return "";const withoutNumber=text.replace(/^[（(]?\s*1\s*[）).、．:：]\s*/,"");return withoutNumber.split(/\s*(?:[；;]|[（(]?\s*2\s*[）).、．:：])\s*/)[0].replace(/[。；;，,：:\s]+$/g,"").trim()}
function firstAdmissionDiagnosis(notes,fallback=""){const admission=(notes||[]).find(note=>/入院记录/.test(String(note.title||"")));if(admission){const text=String(admission.text||""),match=["初步诊断","入院诊断"].map(label=>({label,index:text.lastIndexOf(label)})).filter(item=>item.index>=0).sort((a,b)=>b.index-a.index)[0];if(match){const section=text.slice(match.index,match.index+800).split(/(?:修正诊断|补充诊断|最后诊断|确定诊断|诊断依据|记录者|医师签名|住院医师|主治医师|上级医师|\bID\s*[：:])/)[0],diagnosis=firstDiagnosisText(section);if(diagnosis)return diagnosis}}return firstDiagnosisText(fallback)}
async function emrLabDetails(token, emrData, reports) {
  const recent = (reports || []).slice(0, 50);
  const result = await Promise.all(recent.map(async report => {
    const reportId = report.hdcInspRptId || report.inspRptId || report.ensLogId || report.reportId;
    if (!reportId) return [];
    try {
      const response = await emrPost(token, "MES0023", {...emrData, inspOrdInfo:{hdcInspRptId:reportId}});
      return rows(response).map(item=>({...item, reportId, reportDate:report.inspRptDate || report.reportDate || report.createDate || ""}));
    } catch (error) { log("warn","lab_detail_failed",{message:error.message,hasReportId:true}); return []; }
  }));
  const items=result.flat();
  log("info","lab_detail_summary",{reportCount:recent.length,itemCount:items.length,fieldKeys:items[0]?Object.keys(items[0]).slice(0,20):[]});
  return items;
}
function splitOrders(items) {
  const unique=new Map();
  for(const item of items||[]){
    const name=item.orderName||item.itemName||item.medicalName||"未命名医嘱";
    const priorityCode=String(item.ordPriCode ?? "").trim().toUpperCase();
    const priorityDesc=String(item.ordPriDesc || "");
    const legacy=String(item.orderType||item.orderClass||item.longTermFlag||item.orderFlag||"");
    const type=/长期|LONG/.test(priorityDesc.toUpperCase()) || /^(?:1(?:\.0)?|L|LONG)$/.test(priorityCode) || /长期|long|L$/i.test(legacy) ? "long" : "short";
    const key=`${type}:${name}`;
    if(!unique.has(key)) unique.set(key,{...item,orderName:name,group:type,count:1}); else unique.get(key).count++;
  }
  return {long:[...unique.values()].filter(x=>x.group==="long"),short:[...unique.values()].filter(x=>x.group==="short")};
}
function cmisVisitId(enc) {
  const candidates=[enc.visitId,enc.hosEncId,enc.hdcEncId,enc.hosPatRegNo].filter(Boolean).map(String);
  for(const value of candidates){if(/^\d+$/.test(value))return value;const match=value.match(/[|_](\d+)$/);if(match)return match[1];}
  throw Error("无法从 EMR 就诊记录中得到 CMIS 所需的住院次数 Vid");
}
function htmlText(html) { return String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,"").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim(); }
function htmlAttr(tag, name) { return String(tag).match(new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1|\\b${name}\\s*=\\s*([^\\s>]+)`,"i"))?.[2] || String(tag).match(new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1|\\b${name}\\s*=\\s*([^\\s>]+)`,"i"))?.[3] || ""; }
function directoryDate(value) {
  const match=String(value).match(/(\d{2})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2})时/);
  if(!match)return "";
  const [,yy,month,day,hour]=match;
  return `20${yy}-${month.padStart(2,"0")}-${day.padStart(2,"0")}T${hour.padStart(2,"0")}:00:00+08:00`;
}
function documentDirectory(html) {
  const documents=[];
  for (const match of String(html).matchAll(/<div\b[^>]*\bclass\s*=\s*(["'])[^"']*\bpanel-body\b[^"']*\1[^>]*>/gi)) {
    const fileId=htmlAttr(match[0],"value") || htmlAttr(match[0],"data-fileid") || htmlAttr(match[0],"data-file-id");
    if (!fileId) continue;
    const contentStart=match.index+match[0].length;
    const closeIndex=String(html).indexOf("</div>",contentStart);
    const inner=String(html).slice(contentStart,closeIndex<0?contentStart+1000:closeIndex);
    const label=htmlText(inner);
    const date=directoryDate(label);
    const title=label.replace(/\d{2}\/\d{1,2}\/\d{1,2}\s+\d{1,2}时/g,"").replace(/^[\s ]+|[\s ]+$/g,"") || "住院病历文书";
    documents.push({fileId,title,date});
  }
  return [...new Map(documents.map(item=>[item.fileId,item])).values()];
}
async function inpatientDocuments(pid, enc) {
  if (!process.env.INPATIENT_EMR_BASE || !process.env.HOSPITAL_NO) return [];
  const base = process.env.INPATIENT_EMR_BASE.replace(/\/$/, ""), visitId=cmisVisitId(enc);
  if (!visitId) return [];
  const homeUrl=`${base}/?HOSPITAL_NO=${encodeURIComponent(process.env.HOSPITAL_NO)}&PATIENT_ID=${encodeURIComponent(pid)}&VISIT_ID=${encodeURIComponent(visitId)}`;
  const home=await safeFetch("住院病历首页",homeUrl,{method:"GET"}); if(!home.ok) throw Error(`住院病历首页失败（${home.status}）`); const homeHtml=await home.text();
  // The homepage fileId (for example 2) is a required directory parameter;
  // it is not the fileId of the admission note itself.
  const fileId=homeHtml.match(/<span\b[^>]*\bid\s*=\s*["']span_index_fileid["'][^>]*>\s*([^<\s]+)/i)?.[1] || homeHtml.match(/(?:name|id)\s*=\s*["']fileId["'][^>]*\bvalue\s*=\s*["']?([^"'\s>]+)/i)?.[1] || homeHtml.match(/\bvalue\s*=\s*["']?([^"'\s>]+)[^>]*(?:name|id)\s*=\s*["']fileId["']/i)?.[1] || homeHtml.match(/\bfileId\s*[:=]\s*["']?([\w.-]+)/i)?.[1] || homeHtml.match(/[?&]fileId=([^&"'\s]+)/i)?.[1]; if(!fileId){log("warn","inpatient_file_id_missing",{htmlLength:homeHtml.length});return []}
  // deptcode/inpno are optional in the verified hospital page. Supplying EMR
  // platform department identifiers can make this legacy service return an empty tree.
  const params=new URLSearchParams({hospitalNo:process.env.HOSPITAL_NO,patientId:pid,visitId:String(visitId),fileId,deptcode:"",inpno:""});
  const index=await safeFetch("住院病历目录",`${base}/Medical/Index?${params}`,{method:"GET"}); if(!index.ok) throw Error(`住院病历目录失败（${index.status}）`); const indexHtml=await index.text();
  const documents=documentDirectory(indexHtml).slice(0,80);
  log("info","inpatient_document_directory",{homeFileId:fileId,documentCount:documents.length,hasAdmission:documents.some(item=>/入院记录/.test(item.title)),titles:documents.slice(0,12).map(item=>item.title)});
  const notes=[]; for(const document of documents){const record=await safeFetch("住院病历正文",`${base}/Medical/MedicalRecord?fileId=${encodeURIComponent(document.fileId)}`,{method:"GET"});if(record.ok){const html=await record.text(),text=htmlText(html);if(text)notes.push({title:document.title,date:document.date||new Date().toISOString(),text,source:"INPATIENT_EMR",fileId:document.fileId});}}
  // 部分病区的目录不渲染 panel-body；该服务提供独立的病程只读入口作为兜底。
  if(!notes.length){const course=await safeFetch("住院病程记录",`${base}/Medical/GetCourse?${new URLSearchParams({hospitalNo:process.env.HOSPITAL_NO,patientId:pid,visitId:String(visitId)})}`,{method:"GET"});if(course.ok){const raw=await course.text();let courseItems=[];try{const parsed=JSON.parse(raw);courseItems=rows(parsed)}catch{courseItems=[{text:htmlText(raw)}]}for(const item of courseItems){const text=htmlText(item.text||item.content||item.courseContent||item.recordContent||"");if(text)notes.push({title:item.title||item.recordName||"病程记录",date:item.date||item.recordDate||item.createDate||new Date().toISOString(),text,source:"INPATIENT_EMR_COURSE"});}}
  }
  log("info","inpatient_documents_saved",{count:notes.length}); return notes;
}
async function cmisVitals({pid, vid, ward, hospitalCode}) {
  requireConfig(["CMIS_API_BASE"]);
  const servicePath = JSON.stringify({jarName:"vitalsigns", classPath:"cmis.VitalSignsRec", methodName:"getVitalSignsRec_All"});
  const effectiveHospitalCode = process.env.CMIS_HOSPITAL_CODE || hospitalCode || "bj";
  const configured = (process.env.CMIS_WS_API_BASE || process.env.CMIS_API_BASE || "").replace(/\/$/, "");
  const endpoint = /\/wsInterface$/i.test(configured) ? configured : `${configured}/wsInterface`;
  const profiles=[{name:"primary",ward:process.env.CMIS_WARD_CODE||ward||"",wardLabel:process.env.CMIS_WARD_LABEL||"",username:process.env.CMIS_USERNAME||"",token:process.env.CMIS_SESSION_TOKEN||""},{name:"secondary",ward:process.env.CMIS_SECONDARY_WARD_CODE||"",wardLabel:process.env.CMIS_SECONDARY_WARD_LABEL||"",username:process.env.CMIS_SECONDARY_USERNAME||"",token:process.env.CMIS_SECONDARY_SESSION_TOKEN||""}].filter(profile=>profile.ward);
  let last=[];
  for(const configuredProfile of profiles){
    const profile=await cmisWardProfile(configuredProfile,endpoint);
    const callInfo={licence:"Minimax-Jax-Rs-2020-07",hospitalCode:effectiveHospitalCode};if(profile.token)callInfo.token=profile.token;
    const jsonParam={patient_id:pid,visit_id:String(vid),Pid:pid,Vid:String(vid),WCode:profile.ward,WeekNo:"1"};
    const form=new URLSearchParams({servicePath,jsonParam:JSON.stringify(jsonParam),callInfo:JSON.stringify(callInfo)});
    const r=await safeFetch("CMIS 护理查询",endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});log(r.ok?"info":"error","cmis_http_response",{target:endpoint,status:r.status,profile:profile.name,ward:profile.ward});if(!r.ok)continue;
    const raw=await r.json();const records=typeof raw.data==="string"?JSON.parse(raw.data):(raw.data||raw.rows||raw.result||raw);const normalized=parseCmisRecords(records,profile.wardLabel);log("info","cmis_response_summary",{profile:profile.name,ward:profile.ward,wardLabel:profile.wardLabel,recordCount:Array.isArray(records)?records.length:0,vitalCount:normalized.length});if(normalized.length)return normalized;last=normalized;
  }
  return last;
}
async function cmisPatientLocation({pid,vid,ward,hospitalCode}){
  requireConfig(["CMIS_API_BASE"]);
  const configured=(process.env.CMIS_WS_API_BASE||process.env.CMIS_API_BASE||"").replace(/\/$/,""),endpoint=/\/wsInterface$/i.test(configured)?configured:`${configured}/wsInterface`,baseCode=process.env.CMIS_HOSPITAL_CODE||hospitalCode||"bj",patientHospitalCode=baseCode.includes("-")?baseCode:`${baseCode}-${baseCode}`;
  const profiles=[{name:"primary",ward:process.env.CMIS_WARD_CODE||ward||"",wardLabel:process.env.CMIS_WARD_LABEL||"",username:process.env.CMIS_USERNAME||"",token:process.env.CMIS_SESSION_TOKEN||""},{name:"secondary",ward:process.env.CMIS_SECONDARY_WARD_CODE||"",wardLabel:process.env.CMIS_SECONDARY_WARD_LABEL||"",username:process.env.CMIS_SECONDARY_USERNAME||"",token:process.env.CMIS_SECONDARY_SESSION_TOKEN||""}].filter(profile=>profile.ward);
  for(const configuredProfile of profiles){
    const profile=await cmisWardProfile(configuredProfile,endpoint),servicePath={jarName:"patients",classPath:"cmis.Patients",methodName:"getPatientsForWardDt"},now=new Date(),local=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace("T"," "),jsonParam={filter:` ward_code in ( '${String(profile.ward).replace(/'/g,"''")}') `,admission_dt:local,flag:"0"},callInfo={licence:"Minimax-Jax-Rs-2020-07",hospitalCode:patientHospitalCode};
    const form=new URLSearchParams({servicePath:JSON.stringify(servicePath),jsonParam:JSON.stringify(jsonParam),callInfo:JSON.stringify(callInfo)}),response=await safeFetch("CMIS 患者床位查询",endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
    if(!response.ok)continue;
    const raw=await response.json(),records=cmisPatientRows(raw),matched=records.find(item=>String(item.patient_id||item.patientId||item.pid||"").toUpperCase()===String(pid).toUpperCase()&&(!item.visit_id||String(item.visit_id)===String(vid)))||records.find(item=>String(item.patient_id||item.patientId||item.pid||"").toUpperCase()===String(pid).toUpperCase());
    log("info","cmis_patient_location_summary",{profile:profile.name,ward:profile.ward,recordCount:records.length,found:Boolean(matched),fieldKeys:records[0]?Object.keys(records[0]).slice(0,80):[]});
    if(matched)return {cmisWard:normalizeCmisWard(matched.ward_name,matched.wardName,profile.wardLabel),cmisBed:normalizeCmisBed(matched.bed_no,matched.bedNo,matched.bed_name),cmisInpNo:normalizeCmisInpNo(matched.inp_no,matched.inpNo,matched.inpatient_no,matched.medical_record_no),cmisWardCode:String(matched.ward_code||profile.ward||"")};
  }
  return {};
}
function cmisPatientRows(value,depth=0){if(depth>6||value===undefined||value===null)return [];if(typeof value==="string"){try{return cmisPatientRows(JSON.parse(value),depth+1)}catch{return []}}if(Array.isArray(value)){const patients=value.filter(item=>item&&typeof item==="object"&&(item.patient_id||item.patientId||item.inp_no||item.inpNo));if(patients.length)return patients;return value.flatMap(item=>cmisPatientRows(item,depth+1))}if(typeof value==="object")return ["data","rows","result"].flatMap(key=>cmisPatientRows(value[key],depth+1));return []}
async function cmisNursingRecords({pid, vid}) {
  requireConfig(["CMIS_API_BASE"]);
  const configured=(process.env.CMIS_WS_API_BASE || process.env.CMIS_API_BASE || "").replace(/\/$/, "");
  const endpoint=/\/wsInterface$/i.test(configured) ? configured : `${configured}/wsInterface`;
  const servicePath={jarName:"",classPath:"",sqlId:"cmis.nursing_info.get",methodName:"interfaceDql"};
  const end=new Date(), start=new Date(Date.now()-7*864e5);
  const toDate=value=>value.toISOString().slice(0,10);
  const jsonParam={patient_id:pid,visit_id:String(vid),dts:toDate(start),dte:toDate(end),filter:" t.normal_flag = 0"};
  const form=new URLSearchParams({servicePath:JSON.stringify(servicePath),jsonParam:JSON.stringify(jsonParam),callInfo:JSON.stringify({licence:"Minimax-Jax-Rs-2020-07"})});
  const response=await safeFetch("CMIS 一般护理记录查询",endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
  if(!response.ok) throw Error(`CMIS 一般护理记录查询失败（${response.status}）`);
  const raw=await response.json(), data=typeof raw.data==="string"?JSON.parse(raw.data):(raw.data||raw.rows||raw.result||raw);
  const location=cmisLocation(data);
  const records=(Array.isArray(data)?data:[]).filter(item=>item && item.info && item.info!=="换页").map(item=>({date:item.recording_datetime,title:"一般护理记录",text:htmlText(item.info),nurse:item.user_name || "",source:"CMIS_NURSING",cmisWard:normalizeCmisWard(item.ward_no,item.ward_code,item.ward_name,item.ward_id,location.ward),cmisBed:normalizeCmisBed(item.bed_no,item.bed_code,item.bed_name,item.bed_id,location.bed)})).filter(item=>item.text);
  log("info","cmis_nursing_records_summary",{recordCount:records.length,fieldKeys:Array.isArray(data)&&data[0]?Object.keys(data[0]):[]});
  return records;
}
const cmisWardCache=new Map();
async function cmisWardProfile(profile,endpoint){
  const revision=process.env.RESIDENTVIEW_AUTH_REVISION||"",key=`${profile.username}|${profile.ward}|${revision}`;
  if(cmisWardCache.has(key))return {...profile,...cmisWardCache.get(key)};
  let resolved={ward:profile.ward,wardLabel:normalizeCmisWard(profile.wardLabel)};
  if(profile.username)try{
    const form=new URLSearchParams({servicePath:JSON.stringify({jarName:"",classPath:"",sqlId:"get_user_baseinfo",methodName:"interfaceDql"}),jsonParam:JSON.stringify({user_id:profile.username}),callInfo:JSON.stringify({licence:"Minimax-Jax-Rs-2020-07"})});
    const response=await safeFetch("CMIS 病区资料查询",endpoint,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
    if(response.ok){const raw=await response.json(),payload=typeof raw.data==="string"?JSON.parse(raw.data):(raw.data||raw.rows||raw.result||raw),list=Array.isArray(payload)?payload:(payload?.rows||payload?.data?.rows||payload?.data||payload?.result||[]),user=(Array.isArray(list)?list:[list])[0]||{};resolved={ward:String(user.ward_id||user.in_ward_id||user.wards||user.those_ward||profile.ward).trim(),wardLabel:normalizeCmisWard(user.ward_no,user.ward_code,user.ward_name,user.ward_desc,user.dept_name,...Object.values(user),profile.wardLabel)};log("info","cmis_ward_profile",{profile:profile.name,ward:resolved.ward,wardLabel:resolved.wardLabel,fieldKeys:Object.keys(user).slice(0,30)})}
  }catch(error){log("warn","cmis_ward_profile_failed",{profile:profile.name,message:error.message})}
  cmisWardCache.set(key,resolved);return {...profile,...resolved};
}
function normalizeCmisWard(...values){for(const value of values.flat(Infinity)){const match=String(value??"").toUpperCase().match(/(?:^|[^A-Z0-9])(C\s*0*\d{1,3})(?:[^A-Z0-9]|$)/);if(match)return match[1].replace(/\s+/g,"")}return ""}
function normalizeCmisBed(...values){for(const value of values.flat(Infinity)){const text=String(value??"").trim();if(!text)continue;const match=text.match(/(?:^|[^0-9])(\d{1,3})(?:\s*床|[^0-9]|$)/);if(match)return String(Number(match[1]))}return ""}
function normalizeCmisInpNo(...values){for(const value of values.flat(Infinity)){const match=String(value??"").match(/(?:^|\D)(\d{6})(?:\D|$)/);if(match)return match[1]}return ""}
function cmisLocation(records,fallbackWard=""){const objects=[];for(const record of Array.isArray(records)?records:[]){objects.push(record);let detail=record?.data;try{if(typeof detail==="string")detail=JSON.parse(detail)}catch{}if(Array.isArray(detail))objects.push(...detail);else if(detail&&typeof detail==="object")objects.push(detail)}const wardValues=[],bedValues=[];for(const item of objects){if(!item||typeof item!=="object")continue;wardValues.push(item.ward_no,item.ward_code,item.ward_name,item.ward_id,item.wardNo,item.wardCode,item.wardName,item.wardId,item.in_ward_id,item.dept_code,item.dept_name);bedValues.push(item.bed_no,item.bed_code,item.bed_name,item.bed_id,item.bedNo,item.bedCode,item.bedName,item.bedId,item.bed)}return {ward:normalizeCmisWard(wardValues,fallbackWard),bed:normalizeCmisBed(bedValues)}}
function parseCmisRecords(records,fallbackWard="") {
  const location=cmisLocation(records,fallbackWard);
  return (Array.isArray(records) ? records : []).flatMap(record => {
    const detail = typeof record.data === "string" ? JSON.parse(record.data) : (record.data || record);
    const entries = Array.isArray(detail) ? detail : [detail];
    return entries.flatMap(item => ({ date:record.recording_date || item.recording_date, names:String(item.vital_signs || "").split(/[,，]/), values:String(item.vital_signs_values || "").split(/[,，]/), units:String(item.units || "").split(/[,，]/), cmisWard:normalizeCmisWard(item.ward_no,item.ward_code,item.ward_name,record.ward_no,record.ward_code,record.ward_name,location.ward), cmisBed:normalizeCmisBed(item.bed_no,item.bed_code,item.bed_name,record.bed_no,record.bed_code,record.bed_name,location.bed) })).flatMap(item => item.names.map((name,i) => ({date:item.date, label:String(name).trim(), metric:metric(name), value:Number(item.values[i]), unit:item.units[i] || "",cmisWard:item.cmisWard,cmisBed:item.cmisBed})));
  }).filter(item => Number.isFinite(item.value)).map(item=>({...item,metric:item.metric||"other"}));
  return normalized;
}
function metric(s) { s=String(s); if(/体温/.test(s)) return "temperature"; if(/心率|脉搏/.test(s)) return "heartRate"; if(/收缩/.test(s)) return "systolic"; if(/舒张/.test(s)) return "diastolic"; if(/血糖/.test(s)) return "bloodGlucose"; if(/引流/.test(s)) return "drainage"; return null; }
function normalize(p) { return {...p, updatedAt:new Date().toISOString(), vitals:(p.vitals||[]).filter(x => Date.parse(x.date) >= Date.now()-7*864e5)}; }
function recordKey(item,fields){for(const field of fields){const value=item?.[field];if(value!==undefined&&value!==null&&String(value).trim())return `${field}:${String(value).trim()}`}return JSON.stringify(item||{})}
function mergeRecords(previous,next,fields){const merged=new Map();for(const item of [...(Array.isArray(previous)?previous:[]),...(Array.isArray(next)?next:[])]){if(!item)continue;const key=fields.map(field=>String(item[field]??"").trim()).filter(Boolean).join("|")||recordKey(item,fields);merged.set(key,{...(merged.get(key)||{}),...item})}return [...merged.values()]}
function mergeOrders(previous,next){const prior=previous&&typeof previous==="object"&&!Array.isArray(previous)?previous:{long:[],short:Array.isArray(previous)?previous:[]},fresh=next&&typeof next==="object"&&!Array.isArray(next)?next:{long:[],short:Array.isArray(next)?next:[]};return {long:mergeRecords(prior.long,fresh.long,["orderName"]),short:mergeRecords(prior.short,fresh.short,["orderName"])}}
function mergePatientIncremental(previous,fresh){if(!previous)return fresh;const merged={...previous,...fresh,vitals:mergeRecords(previous.vitals,fresh.vitals,["metric","date","label"]),nursing:mergeRecords(previous.nursing,fresh.nursing,["source","date","text"]),notes:mergeRecords(previous.notes,fresh.notes,["fileId","title","date"]),orders:mergeOrders(previous.orders,fresh.orders),imaging:mergeRecords(previous.imaging,fresh.imaging,["reportId","applyNo","examApplyNo","orderNo","examItemName","examRptDate"]),labs:mergeRecords(previous.labs,fresh.labs,["reportId","inspItemCode","inspectionDate","inspectionTime"]),lastRefreshError:"",lastRefreshAttemptAt:fresh.updatedAt};merged.vitals=merged.vitals.filter(item=>Date.parse(item.date)>=Date.now()-7*864e5);log("info","patient_incremental_merge",{id:fresh.id,vitals:merged.vitals.length,nursing:merged.nursing.length,notes:merged.notes.length,ordersLong:merged.orders.long.length,ordersShort:merged.orders.short.length,imaging:merged.imaging.length,labs:merged.labs.length});return merged}
function demoPatient(id) { const seed=[...id].reduce((a,c)=>a+c.charCodeAt(0),0), now=Date.now(), vs=[]; for(let d=6;d>=0;d--) for(let h of [8,16]) { const t=new Date(now-d*864e5);t.setHours(h,0,0,0); for(const [metric,base,wiggle,unit] of [["temperature",36.7,1,"°C"],["heartRate",78,22,"bpm"],["systolic",122,18,"mmHg"],["diastolic",76,12,"mmHg"]]) vs.push({date:t.toISOString(),metric,value:+(base+Math.sin((d+h+seed)/4)*wiggle).toFixed(1),unit}); } return normalize({id,name:`演示患者 ${id.slice(-3)}`,bed:`${(seed%30)+1}床`,ward:"心内科一病区",admission:new Date(now-10*864e5).toLocaleDateString("zh-CN"),diagnosis:"待医院接口返回",vitals:vs,notes:[{title:"入院记录",date:new Date(now-9*864e5).toISOString(),text:"演示模式：接入院内 EMR 后将在此展示已授权的入院记录及病程摘要。"},{title:"日常病程记录",date:new Date(now-1*864e5).toISOString(),text:"患者一般情况平稳，继续观察。"}],orders:[{orderName:"演示医嘱",orderDate:new Date(now-1*864e5).toISOString(),status:"执行中"}],imaging:[{examItemName:"胸部 CT（演示）",examRptDate:new Date(now-2*864e5).toISOString(),diagnoseComments:"接入后显示影像报告正文。"}],labs:[{name:"血常规（演示）",date:new Date(now-1*864e5).toISOString(),result:"接入后显示检验结果。"}]}); }

async function refreshPatient(prior){try{return DEMO?mergePatientIncremental(prior,demoPatient(prior.id)):await livePatient(prior.id,prior)}catch(error){const attemptedAt=new Date().toISOString();log("warn","patient_refresh_preserved",{id:prior.id,message:error.message});return {...prior,lastRefreshAttemptAt:attemptedAt,lastRefreshError:error.message};}}
const server=http.createServer(async(req,res)=>{ let url; try { url=new URL(req.url,`http://${req.headers.host}`); if(url.pathname.startsWith("/api/")){ if(req.method==="GET"&&url.pathname==="/api/patients") return json(res,200,{patients, demo:DEMO}); if(req.method==="POST"&&url.pathname==="/api/patients"){const input=await body(req),id=String(input.id||"").trim().toUpperCase();if(!validPatientId(id)) throw Error("患者 ID 应为 M 型登记号或六位数字");const prior=patients.find(patient=>patient.id===id),p=DEMO?mergePatientIncremental(prior,demoPatient(id)):await livePatient(id,prior);patients=[...patients.filter(x=>x.id!==id),p];saveState();return json(res,201,p);} const m=url.pathname.match(/^\/api\/patients\/([^/]+)\/refresh$/);if(req.method==="POST"&&m){const id=decodeURIComponent(m[1]),prior=patients.find(x=>x.id===id);if(!prior)throw Error("患者不存在");const p=await refreshPatient(prior);patients=patients.map(x=>x.id===id?p:x);saveState();return json(res,200,p);} if(req.method==="POST"&&url.pathname==="/api/refresh"){patients=await Promise.all(patients.map(refreshPatient));saveState();return json(res,200,{patients});} if(req.method==="DELETE"&&url.pathname.startsWith("/api/patients/")){const id=decodeURIComponent(url.pathname.slice(14));patients=patients.filter(x=>x.id!==id);saveState();return json(res,204,{});} return json(res,404,{error:"Not found"}); } const file=url.pathname==="/"?"index.html":url.pathname.slice(1); const target=path.resolve(publicDir,file);if(!target.startsWith(publicDir)||!fs.existsSync(target))return text(res,404,"Not found","text/plain");const ext=path.extname(target);text(res,200,fs.readFileSync(target),ext===".js"?"application/javascript; charset=utf-8":ext===".css"?"text/css; charset=utf-8":"text/html; charset=utf-8"); }catch(e){if(url?.pathname?.startsWith("/api/")) log("error","api_request_failed",{method:req.method,path:url.pathname,message:e.message||"请求失败"});json(res,400,{error:e.message||"请求失败"});} });
if(process.env.RESIDENTVIEW_SKIP_LISTEN!=="true")server.listen(PORT,()=>{ log("info","service_started",{port:PORT,mode:DEMO?"demo":"live"}); console.log(`ResidentView running at http://localhost:${PORT} (${DEMO?"demo":"live"})`); });
module.exports={firstAdmissionDiagnosis,normalizeCmisWard,normalizeCmisBed,normalizeCmisInpNo,cmisLocation,cmisPatientRows,mergePatientIncremental,mergeRecords,validPatientId,imagingResultText,appointmentForImaging,scheduleAppointmentDeadline,enrichImagingAppointments,scheduleEnvelope,scheduleDecrypt};
