"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.RESIDENTVIEW_SKIP_LISTEN="true";
process.env.DEMO_MODE="true";
const {mergeDuplicateImagingReports,mergePatientIncremental,parseCmisRecords,parseCmisNursingRows,dedupeCmisNursingRecords,imagingPacsUrl,normalizePacsUrl,schedulePageUrl}=require("../server");

test("imaging report replaces a same-name pending item reported the next day",()=>{
  const merged=mergeDuplicateImagingReports([
    {examItemName:"CT胸部平扫-M.",examRptDate:"2026-08-19 08:00",pendingResultStatus:"已做，结果未出"},
    {examItemName:"CT胸部平扫-M.",examRptDate:"2026-08-20 08:00",diagnoseComments:"检查报告正文"}
  ]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].diagnoseComments,"检查报告正文");
});

test("imaging merge keeps a repeated same-name check that is more than two days apart",()=>{
  const merged=mergeDuplicateImagingReports([
    {examItemName:"CT头部平扫-M.",examRptDate:"2026-08-19 08:00",pendingResultStatus:"未预约"},
    {examItemName:"CT头部平扫-M.",examRptDate:"2026-08-22 08:00",diagnoseComments:"另一项检查的报告"}
  ]);
  assert.equal(merged.length,2);
});

test("CMIS vital records preserve intake and urine output as separate metrics",()=>{
  const records=parseCmisRecords([{recording_date:"2026-08-19 08:00:00",data:JSON.stringify([
    {vital_signs:"入量,尿量",vital_signs_values:"1920,1000",units:"mL,mL"}
  ])}]);
  assert.deepEqual(records.map(item=>[item.metric,item.value,item.unit]),[["intake",1920,"mL"],["output",1000,"mL"]]);
});

test("CMIS special nursing records retain their type for highlighted rendering",()=>{
  const source=[{recording_datetime:"2026-08-20 08:00:00",info:"病情观察记录",user_name:"护士",normal_flag:1}];
  const records=parseCmisNursingRows(source,"special");
  assert.equal(records.length,1);
  assert.equal(records[0].recordType,"special");
  assert.equal(records[0].title,"特殊护理记录");
  assert.equal(dedupeCmisNursingRecords([...records,...records]).length,1);
});

test("PACS viewer URL is extracted from EMR onclick and serial fields",()=>{
  const html="EO.showOtherReport('http://192.192.1.91/webpacs/2dimage/?checkserialnum=20260819000399','查看影像报告','1')";
  assert.equal(new URL(imagingPacsUrl({viewerHtml:html})).searchParams.get("checkserialnum"),"20260819000399");
  assert.equal(new URL(imagingPacsUrl({checkSerialNum:"20260819000399"})).searchParams.get("checkserialnum"),"20260819000399");
  assert.equal(new URL(imagingPacsUrl({examId:"20260819000399",examItemName:"CT头部平扫"})).searchParams.get("checkserialnum"),"20260819000399");
  assert.equal(normalizePacsUrl("https://example.com/?checkserialnum=20260819000399"),"");
});

test("appointment page URL carries the current inpatient and configured scheduler user",()=>{
  const priorId=process.env.SCHEDULE_USER_ID,priorName=process.env.SCHEDULE_USER_NAME;
  process.env.SCHEDULE_USER_ID="Y04774";process.env.SCHEDULE_USER_NAME="王海峰";
  const url=schedulePageUrl("M003000002"),hash=new URL(url).hash;
  assert.match(hash,/sick_id=M003000002/);assert.match(hash,/user_id=Y04774/);assert.match(decodeURIComponent(hash),/user_name=王海峰/);
  if(priorId===undefined)delete process.env.SCHEDULE_USER_ID;else process.env.SCHEDULE_USER_ID=priorId;if(priorName===undefined)delete process.env.SCHEDULE_USER_NAME;else process.env.SCHEDULE_USER_NAME=priorName;
});

test("incremental refresh keeps the last valid diagnosis when the new response is empty",()=>{
  const merged=mergePatientIncremental(
    {id:"M003000001",diagnosis:"脑血管狭窄",primaryDiagnosis:"椎动脉狭窄",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],labs:[]},
    {id:"M003000001",diagnosis:"—",primaryDiagnosis:"—",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],labs:[],updatedAt:new Date().toISOString()}
  );
  assert.equal(merged.diagnosis,"脑血管狭窄");
  assert.equal(merged.primaryDiagnosis,"椎动脉狭窄");
});

test("incremental refresh accepts a newly retrieved valid diagnosis",()=>{
  const merged=mergePatientIncremental(
    {id:"M003000001",diagnosis:"旧诊断",primaryDiagnosis:"旧第一诊断",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],labs:[]},
    {id:"M003000001",diagnosis:"新诊断",primaryDiagnosis:"新第一诊断",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],labs:[],updatedAt:new Date().toISOString()}
  );
  assert.equal(merged.diagnosis,"新诊断");
  assert.equal(merged.primaryDiagnosis,"新第一诊断");
});
