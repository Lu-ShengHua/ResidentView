"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const format=require("../relay/ResidentView.Relay.Service/wwwroot/record-format.js");

test("mobile lab formatter recognizes EMR inspection detail fields",()=>{
  const item={inspItemDesc:"★ 白细胞计数",inspValue:"5.7",inspResultUnitCode:"10^9/L",inspResultRange:"3.5-9.5",inspAbnoFlag:"N",inspRptDate:"2026-08-12T08:00:00+08:00"};
  assert.equal(format.labTitle(item),"★ 白细胞计数");
  assert.equal(format.labValue(item),"5.7");
  assert.equal(format.labUnit(item),"10^9/L");
  assert.equal(format.labRange(item),"3.5-9.5");
  assert.equal(format.labDate(item),"2026-08-12T08:00:00+08:00");
});

test("mobile lab formatter supports alternate inspection names and code fallback",()=>{
  assert.equal(format.labTitle({inspectionItemDesc:"血红蛋白"}),"血红蛋白");
  assert.equal(format.labTitle({inspItemCode:"WBC"}),"检验项目 WBC");
  assert.equal(format.labTitle({}),"未命名检验");
});

test("mobile records are sorted newest first and undated items remain last",()=>{
  const records=[{name:"old",date:"2026年08月12日 08:00"},{name:"unknown"},{name:"new",date:"2026-08-20T10:30:00+08:00"}];
  assert.deepEqual(format.latestFirst(records).map(item=>item.name),["new","old","unknown"]);
});

test("mobile lab groups match desktop report grouping and put latest report first",()=>{
  const records=[
    {reportId:"A",reportName:"血常规",reportDate:"2026-08-20T08:00:00+08:00",inspItemDesc:"白细胞",inspectionValue:"12",inspAbnoFlag:"H"},
    {reportId:"A",reportName:"血常规",reportDate:"2026-08-20T08:00:00+08:00",inspItemDesc:"红细胞",inspectionValue:"4.5",inspAbnoFlag:"N"},
    {reportId:"B",reportName:"肝功能",reportDate:"2026-08-22T09:00:00+08:00",inspItemDesc:"谷丙转氨酶",inspectionValue:"24",inspAbnoFlag:"N"}
  ];
  const groups=format.labGroups(records);
  assert.deepEqual(groups.map(group=>group.title),["肝功能","血常规"]);
  assert.equal(groups[1].abnormalCount,1);
  assert.equal(groups[1].items[0].inspItemDesc,"白细胞");
});
