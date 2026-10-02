const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {createEmrContext, isEmrPatientPage} = require("../shared/emr-session");
const preload = fs.readFileSync(path.join(__dirname,"../emr-preload.js"),"utf8");

function page(context, url="http://132.147.100.33/EMR/emrviewdoctor/html/index.html", child=false) {
  const values=new Map([["hdcPatientId","old-patient"],["PatVisitNumber","old-visit"],["Token","expired"],["PassWord","old-password"]]);
  const events=[];
  const window={}; window.top=child?{}:window;
  const sandbox={window,location:new URL(url),sessionStorage:{clear:()=>values.clear(),setItem:(key,value)=>values.set(key,value)},require:()=>({ipcRenderer:{sendSync:()=>context,send:event=>events.push(event)}})};
  vm.runInNewContext(preload,sandbox);
  return {values,events};
}

test("EMR launch obtains a fresh token without sending a password to the page",async()=>{
  const context=await createEmrContext("m009999999",{EMR_USERNAME:"test-user",EMR_PASSWORD:"secret",EMR_ROLE:"test-role",EMR_SYSTEM_CODE:"test-system",EMR_BUSINESS_FIELD_CODE:"00001"},async force=>{assert.equal(force,true);return "fresh-token"});
  assert.equal(context.patientId,"M009999999");
  assert.equal(context.token,"fresh-token");
  assert.equal("password" in context,false);
  const {values,events}=page(context);
  assert.equal(values.get("Token"),"fresh-token");
  assert.equal(values.get("UserCode"),"test-user");
  assert.equal(values.get("Role"),"test-role");
  assert.equal(values.get("SYS"),"test-system");
  assert.equal(values.get("HospitalCode"),"00001");
  assert.equal(values.get("PATHosPatientID"),"M009999999");
  for(const key of ["hdcPatientId","PatVisitNumber","hosPatientId","PassWord"])assert.equal(values.has(key),false);
  assert.deepEqual(events,["emr:context-ready"]);
});

test("EMR context rejects invalid patients and off-origin pages before authorizing",async()=>{
  const getToken=()=>{throw Error("unexpected authorization")};
  await assert.rejects(createEmrContext("invalid",{},getToken),/登记号无效/);
  for(const url of ["http://132.147.100.33.evil/EMR/emrviewdoctor/html/index.html","http://132.147.100.33:8080/EMR/emrviewdoctor/html/index.html","http://132.147.100.33/EMR/login/login.html"]){
    assert.equal(isEmrPatientPage(url),false);
    await assert.rejects(createEmrContext("999999",{EMR_WEB_BASE:url},getToken),/地址不符合/);
    assert.deepEqual(page({patientId:"999999",token:"secret"},url).events,[]);
  }
  assert.deepEqual(page({patientId:"999999",token:"secret"},undefined,true).events,[]);
});

test("EMR does not signal readiness without valid credentials",async()=>{
  await assert.rejects(createEmrContext("999999",{},async()=>""),/有效令牌/);
  await assert.rejects(createEmrContext("999999",{},async()=>{throw Error("401")}),/401/);
  assert.deepEqual(page({patientId:"999999"}).events,["emr:context-failed"]);
});
