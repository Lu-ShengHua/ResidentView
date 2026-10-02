"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.RESIDENTVIEW_SKIP_LISTEN="true";
const {collectResultNotifications,mergePatientIncremental}=require("../server");
test("lab notification includes all values, units and abnormal flags, including zero",()=>{
  const fresh=patient({labs:[
    {reportId:"R1",reportName:"生化",inspItemDesc:"★尿素",inspectionValue:9.2,inspResultUnitCode:"mmol/L",inspAbnoFlag:"H"},
    {reportId:"R1",reportName:"生化",inspItemDesc:"检验零值",inspectionValue:0,inspResultUnitCode:"U/L",inspAbnoFlag:"N"}
  ]});
  const event=collectResultNotifications(patient(),fresh)[0];
  assert.equal(event.results.length,2);
  assert.equal(event.results[0].inspAbnoFlag,"H");
  assert.equal(event.results[0].inspResultUnitCode,"mmol/L");
  assert.equal(event.results[1].inspectionValue,0);
});
test("legacy notification gains lab values and an exact imaging report without changing its age",()=>{
  const {enrichResultNotification}=require("../server");
  const event={id:"lab|report:R1",type:"lab",createdAt:"2026-09-01T10:00:00Z"};
  const enriched=enrichResultNotification(event,{labs:[{reportId:"R1",inspItemDesc:"钠",inspectionValue:"138",inspResultUnitCode:"mmol/L"}]});
  assert.equal(enriched.results[0].inspectionValue,"138");
  assert.equal(enriched.createdAt,event.createdAt);
  const imaging=enrichResultNotification({id:"imaging-result|applyNo:A1",name:"CT"},{imaging:[
    {applyNo:"A2",examItemName:"CT",diagnoseComments:"另一次检查"},
    {applyNo:"A1",examItemName:"CT",diagnoseComments:"对应报告",pacsUrl:"http://192.192.1.91/webpacs/2dimage/?checkserialnum=20260909000001"}
  ]});
  assert.equal(imaging.imaging.diagnoseComments,"对应报告");
  assert.match(imaging.pacsUrl,/20260909000001/);
});
test("ambiguous historical examinations never acquire another report's link",()=>{
  const {enrichResultNotification}=require("../server");
  const event={id:"imaging-result|unknown",type:"imaging-result",name:"CT头部",eventDate:"2026-09-09 10:00"};
  const enriched=enrichResultNotification(event,{imaging:[
    {applyNo:"A2",examItemName:"CT头部",examRptDate:"2026-09-09 09:00",diagnoseComments:"另一检查"},
    {applyNo:"A3",examItemName:"CT头部",examRptDate:"2026-09-09 11:00",diagnoseComments:"重复检查"}
  ]});
  assert.equal(enriched.imaging,undefined);
});

function patient(overrides={}){
  return {id:"M003000001",name:"测试患者",diagnosis:"—",primaryDiagnosis:"—",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],labs:[],updatedAt:"2026-09-03T08:00:00+08:00",...overrides};
}

test("new laboratory items create one notification per report",()=>{
  const previous=patient({labs:[{source:"PRI",reportId:"old",reportName:"血常规",inspItemCode:"WBC",inspectionDate:"2026-09-02 09:00"}]});
  const fresh=patient({labs:[
    {source:"PRI",reportId:"new",reportName:"肝肾功能",inspItemCode:"ALT",inspectionDate:"2026-09-03",inspectionTime:"10:20"},
    {source:"PRI",reportId:"new",reportName:"肝肾功能",inspItemCode:"CREA",inspectionDate:"2026-09-03",inspectionTime:"10:20"}
  ]});
  const events=collectResultNotifications(previous,fresh);
  assert.equal(events.length,1);
  assert.equal(events[0].type,"lab");
  assert.equal(events[0].name,"肝肾功能");
  assert.equal(events[0].eventDate,"2026-09-03 10:20");
});

test("appointment becoming performed creates a status notification",()=>{
  const previous=patient({imaging:[{applyNo:"A1",examItemName:"CT头部平扫-M.",appointmentDate:"2026-09-03",appointmentApm:"09:00~09:30",pendingResultStatus:"已预约，时间2026-09-03 09:00~09:30"}]});
  const fresh=patient({imaging:[{applyNo:"A1",examItemName:"CT头部平扫-M.",appointmentDate:"2026-09-03",appointmentApm:"09:00~09:30",pendingResultStatus:"已查，结果未出"}]});
  const events=collectResultNotifications(previous,fresh);
  assert.equal(events.length,1);
  assert.equal(events[0].type,"imaging-status");
  assert.equal(events[0].name,"CT头部平扫-M.");
});

test("a newly returned imaging report is persisted without duplicating notifications",()=>{
  const previous=patient({imaging:[{applyNo:"A2",examItemName:"MR颈椎平扫",pendingResultStatus:"已查，结果未出"}]});
  const fresh=patient({imaging:[{applyNo:"A2",examItemName:"MR颈椎平扫",examRptDate:"2026-09-03 11:00",diagnoseComments:"报告正文"}]});
  const first=mergePatientIncremental(previous,fresh);
  assert.equal(first.resultNotifications.length,1);
  assert.equal(first.resultNotifications[0].type,"imaging-result");
  const second=mergePatientIncremental(first,fresh);
  assert.equal(second.resultNotifications.length,1);
});
