"use strict";
function syncMetricSlider(){
  const box=document.querySelector("#metricButtons"),button=box?.querySelector("button.active"),slider=box?.querySelector(".metric-slider");
  if(!button||!slider)return;
  slider.style.width=button.offsetWidth+"px";
  slider.style.height=button.offsetHeight+"px";
  slider.style.transform="translate("+button.offsetLeft+"px,"+button.offsetTop+"px)";
}

const remarkDrafts = new Map();
let remarkPatientId = null, remarkDate = "";
function localDateKey(value = new Date()) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-") : "";
}
function monthDay(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? (date.getMonth() + 1) + "-" + date.getDate() : "日期不详";
}
function savedRemarks(patient) {
  return [...(patient.remarks || [])].filter(item => item.date && String(item.text || "").trim()).sort((a, b) => b.date.localeCompare(a.date));
}
function latestRemark(patient) { return savedRemarks(patient)[0] || null; }
function remarkDraftKey(id, date) { return id + "|" + date; }
function renderRemarks(patient) {
  if (remarkPatientId !== patient.id) { remarkPatientId = patient.id; remarkDate = localDateKey(); }
  const day = remarkDate || localDateKey(), saved = (patient.remarks || []).find(item => item.date === day);
  const draft = remarkDrafts.get(remarkDraftKey(patient.id, day));
  document.querySelector("#remarkDate").value = day;
  document.querySelector("#remarkText").value = draft === undefined ? saved?.text || "" : draft;
  document.querySelector("#remarkSaveStatus").textContent = draft !== undefined ? "尚未保存" : saved ? "已保存" : "";
  document.querySelector("#remarkHistory").innerHTML = savedRemarks(patient).map((item, index) =>
    '<details class="record-fold remark-history-item" ' + (index === 0 ? "open" : "") + '><summary><b>' + esc(item.date) +
    '</b>' + (index === 0 ? '<span class="lab-group-badge">最新</span>' : "") + '</summary><p>' + esc(item.text) +
    '</p><button type="button" class="secondary" data-edit-remark="' + esc(item.date) + '">编辑</button></details>'
  ).join("") || '<p class="hint">暂无已保存的备注。</p>';
}
function printVitalSummary(patient) {
  const vital = key => latestVital(patient, key), parts = [];
  const append = (key, label, unit) => { const item = vital(key); if (item) parts.push(label + " " + esc(item.value) + esc(item.unit || unit || "") + "（" + monthDay(item.date) + "）"); };
  append("temperature", "体温", "℃"); append("heartRate", "心率", "bpm");
  const systolic = vital("systolic"), diastolic = vital("diastolic");
  if (systolic || diastolic) {
    const sd = systolic ? monthDay(systolic.date) : "", dd = diastolic ? monthDay(diastolic.date) : "";
    parts.push(sd && dd && sd === dd ? "血压 " + esc(systolic.value) + "/" + esc(diastolic.value) + "（" + sd + "）" :
      "血压 " + (systolic ? esc(systolic.value) + "（" + sd + "）" : "—") + "/" + (diastolic ? esc(diastolic.value) + "（" + dd + "）" : "—"));
  }
  append("bloodGlucose", "血糖", "mmol/L");
  const drainage = latestVitalWithin(patient, "drainage", 2 * 864e5);
  if (drainage) parts.push("前日引流 " + esc(drainage.value) + esc(drainage.unit || "mL") + "（" + monthDay(drainage.date) + "）");
  return parts.map(value => '<span class="printed-vital">' + value + "</span>").join(" ");
}
function latestVitalWithin(patient, metric, maxAge, referenceTime = Date.now()) {
  const cutoff = referenceTime - maxAge;
  return (patient.vitals || []).filter(item => {
    const time = new Date(item.date).getTime();
    return item.metric === metric && Number.isFinite(Number(item.value)) && Number.isFinite(time) && time >= cutoff && time <= referenceTime;
  }).sort((a, b) => new Date(b.date) - new Date(a.date))[0];
}
function splitRemarkForPrint(text) {
  const chars = [...String(text || "")];
  let lines = 1, width = 0, index = 0;
  for (; index < chars.length; index++) {
    const char = chars[index], size = /[\u0000-\u007f]/.test(char) ? .6 : 1;
    if (char === "\n" || width + size > 18) { lines++; width = 0; }
    if (lines > 3) break;
    if (char !== "\n") width += size;
  }
  return { text: chars.slice(0, index).join("").trimEnd(), continued: index < chars.length };
}
function printedRemark(patient) {
  const latest = latestRemark(patient);
  if (!latest) return '<div class="round-daily-remark"></div>';
  const preview = splitRemarkForPrint(latest.text);
  return '<div class="round-daily-remark"><b>备注 ' + monthDay(latest.date + "T00:00:00") + '</b><p>' +
    esc(preview.text) + (preview.continued ? '…<br><strong>见备注续页</strong>' : "") + "</p></div>";
}
function printRemarkContinuations(ordered) {
  return ordered.filter(patient => latestRemark(patient) && splitRemarkForPrint(latestRemark(patient).text).continued).map(patient => {
    const latest = latestRemark(patient);
    return '<section class="remark-continuation"><div class="print-title"><h1>查房备注续页</h1><span>' + esc(latest.date) +
      '</span></div><h2>' + esc(patient.name) + '　' + esc(cmisLocationLabel(patient)) + '　' + esc(patient.id) +
      '</h2><p>' + esc(latest.text) + "</p></section>";
  }).join("");
}
function resultNotificationDetail(item) {
  if (item.type === "lab") {
    const values = (item.results || []).map(value => {
      const flag = labAbnormalFlag(value), abnormal = isAbnormalLab(value), special = specialLabAlert(value);
      return '<span class="notification-lab ' + (special ? "special-" + special.category : abnormal ? "abnormal" : "normal") + '">' + esc(labName(value)) +
        ' <b>' + esc(String(labValue(value)).trim() || "—") + '</b> ' + esc(value.inspResultUnitCode || value.unit || "") +
        (special ? ' <em>' + esc(special.reason) + "</em>" : abnormal ? ' <em>' + esc(flag || "异常") + "</em>" : "") + "</span>";
    }).join("");
    return '<div class="notification-lab-values">' + (values || '<span class="hint">尚未读取到检验数值</span>') + "</div>";
  }
  return '<div class="notification-actions"><button type="button" class="secondary" data-result-open="' + esc(item.id) +
    '" data-result-patient="' + esc(item.patientId) + '">' + (imagingText(item.imaging || {}) ? "打开报告" : "打开检查") +
    '</button>' + (item.pacsUrl ? '<button type="button" class="secondary" data-result-pacs="' + esc(item.id) +
      '" data-result-patient="' + esc(item.patientId) + '">查看影像</button>' : "") + "</div>";
}
function findResultNotification(button) {
  const patient = patients.find(item => item.id === button.dataset.resultPatient);
  const eventId = button.dataset.resultOpen || button.dataset.resultPacs;
  return { patient, event: (patient?.resultNotifications || []).find(item => item.id === eventId) };
}
