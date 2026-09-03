"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.RESIDENTVIEW_SKIP_LISTEN="true";
process.env.DEMO_MODE="true";
const {priEnvelopeValue,priLabGroup,parsePriLabHtml,mergePatientIncremental}=require("../server");

test("PRI WCF double envelope exposes report rows",()=>{
  const value=priEnvelopeValue({success:true,ResultDataValue:JSON.stringify({total:1,rows:[{ReportFormID:"report-1"}]})});
  assert.equal(value.rows[0].ReportFormID,"report-1");
});

test("PRI report names classify blood cell items under full blood cell analysis",()=>{
  assert.equal(priLabGroup("全血细胞计数+5分类检测,网织红细胞分析"),"全血细胞分析");
});

test("PRI result HTML retains starred items, abnormal flag, unit and reference range",()=>{
  const html=`<table id="normalxsl">
    <tr><td>序号</td><td>检验项目</td><td>英文名称</td><td>结果</td><td>状态</td><td>单位</td><td>参考值</td></tr>
    <tr onclick="printResult(x,'30010','item','2026/8/27 0:00:00')"><td>1</td><td>★白细胞</td><td>WBC</td><td><span style="color:red">9.99</span></td><td><span>H</span></td><td>*10^9/L</td><td>3.5-9.5</td></tr>
    <tr onclick="printResult(x,'30080','item','2026/8/27 0:00:00')"><td>2</td><td>★红细胞</td><td>RBC</td><td><span>3.65</span></td><td><span>L</span></td><td>*10^12/L</td><td>4.3-5.8</td></tr>
  </table>`;
  const items=parsePriLabHtml(html,{ReportFormID:"2026-08-27;15;1;x3104",ItemName:"全血细胞计数+5分类检测",RECEIVEDATE:"2026/08/27 00:00:00"});
  assert.equal(items.length,2);
  assert.deepEqual(items.map(item=>item.labGroup),["全血细胞分析","全血细胞分析"]);
  assert.deepEqual(items.map(item=>[item.inspItemCode,item.inspectionValue,item.inspAbnoFlag,item.inspResultUnitCode,item.inspResultRange]),[
    ["30010","9.99","H","*10^9/L","3.5-9.5"],
    ["30080","3.65","L","*10^12/L","4.3-5.8"]
  ]);
});

test("a successful PRI refresh replaces legacy EMR lab rows without duplicating them",()=>{
  const base={id:"M003000003",vitals:[],nursing:[],notes:[],orders:{long:[],short:[]},imaging:[],diagnosis:"诊断",primaryDiagnosis:"诊断"};
  const merged=mergePatientIncremental(
    {...base,labs:[{source:"EMR",reportId:"old",inspItemCode:"WBC",inspectionDate:"2026-08-27"}]},
    {...base,labs:[{source:"PRI",reportId:"new",inspItemCode:"30010",inspectionDate:"2026-08-27"}],updatedAt:new Date().toISOString()}
  );
  assert.deepEqual(merged.labs.map(item=>item.source),["PRI"]);
});
