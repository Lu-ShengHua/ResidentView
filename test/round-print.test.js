"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
function renderer(ordered=[]){
 const sheet={innerHTML:""};
 const context=vm.createContext({
  Date,Map,document:{querySelector:()=>sheet},
  esc:value=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;"),
  printRoundLabItems:()=>"",patientAlertStates:()=>[],abnormalPrintLabs:()=>[],scheduledPrintAppointments:()=>[],
  cmisLocationLabel:p=>p.cmisWard+"-"+p.cmisBed,patientSexAge:()=>"男，56岁",sortedPatients:()=>ordered,$:()=>sheet
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname,"../public/clinical-ui.js"),"utf8"),context);
 const app=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 for(const name of ["latestVital","printPatientCard","renderPrintSheet"])vm.runInContext(app.split(/\r?\n/).find(line=>line.startsWith("function "+name+"(")),context);
 return {context,sheet};
}
test("round sheet uses each measurement's month-day and distinguishes BP dates",()=>{
 const {context}=renderer();
 context.patient={vitals:[
  {metric:"temperature",value:36.5,date:"2026-09-09T10:00:00"},
  {metric:"heartRate",value:85,date:"2026-09-08T10:00:00"},
  {metric:"systolic",value:132,date:"2026-09-09T10:00:00"},
  {metric:"diastolic",value:86,date:"2026-09-08T10:00:00"},
  {metric:"bloodGlucose",value:5.7,date:"2026-09-07T10:00:00"},
  {metric:"drainage",value:0,date:"2026-09-06T10:00:00"}
 ]};
 const result=vm.runInContext("printVitalSummary(patient)",context);
 for(const value of ["体温 36.5℃（9-9）","心率 85bpm（9-8）","血压 132（9-9）/86（9-8）","血糖 5.7mmol/L（9-7）"])assert.ok(result.includes(value),value);
 assert.ok(!result.includes("引流"));
});
test("round sheet prints only the latest drainage record from the previous two days",()=>{
 const {context}=renderer(),now=Date.now(),recent=new Date(now-36*36e5),older=new Date(now-60*36e5);
 context.patient={vitals:[
  {metric:"drainage",value:180,date:older.toISOString(),unit:"mL"},
  {metric:"drainage",value:120,date:recent.toISOString(),unit:"mL"}
 ]};
 const result=vm.runInContext("printVitalSummary(patient)",context);
 assert.ok(result.includes(`前日引流 120mL（${recent.getMonth()+1}-${recent.getDate()}）`));
 assert.ok(!result.includes("180mL"));
 context.patient={vitals:[{metric:"drainage",value:180,date:older.toISOString(),unit:"mL"}]};
 assert.ok(!vm.runInContext("printVitalSummary(patient)",context).includes("引流"));
});
test("round sheet prints only the latest day's note, escapes text and keeps long notes once",()=>{
 const make=index=>({id:"M009000"+index,name:"测试患者"+index,cmisWard:"C09",cmisBed:String(20-index),vitals:[],remarks:[]});
 const ordered=Array.from({length:11},(_,index)=>make(index));
 ordered[0].remarks=[{date:"2026-09-08",text:"不应打印的旧备注"},{date:"2026-09-09",text:"最新备注 <script>"}];
 ordered[1].remarks=[{date:"2026-09-09",text:"唯一长备注 "+"继续观察，核对检验与影像，保持引流通畅。".repeat(12)}];
 const {context,sheet}=renderer(ordered);
 vm.runInContext("renderPrintSheet()",context);
 assert.equal((sheet.innerHTML.match(/class="round-patient"/g)||[]).length,11);
 assert.equal((sheet.innerHTML.match(/class="print-page"/g)||[]).length,2);
 assert.equal((sheet.innerHTML.match(/class="remark-continuation"/g)||[]).length,1);
 assert.ok(!sheet.innerHTML.includes("不应打印的旧备注"));
 assert.ok(sheet.innerHTML.includes("最新备注 &lt;script&gt;"));
 assert.ok(sheet.innerHTML.includes(ordered[1].remarks[0].text));
 assert.ok(sheet.innerHTML.indexOf('class="remark-continuation"')>sheet.innerHTML.lastIndexOf('class="round-patient"'));
});
