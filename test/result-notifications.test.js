"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.RESIDENTVIEW_SKIP_LISTEN="true";
const {collectResultNotifications,mergePatientIncremental}=require("../server");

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
