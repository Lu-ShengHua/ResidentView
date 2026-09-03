"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("fs"),os=require("os"),path=require("path"),crypto=require("crypto"),{spawnSync}=require("child_process");

test("legacy data.json migrates atomically to encrypted state",()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"residentview-state-"));
  try{
    fs.writeFileSync(path.join(directory,"data.json"),JSON.stringify([{id:"M0001",name:"演示患者"}]));
    const child=spawnSync(process.execPath,["-e","process.env.RESIDENTVIEW_SKIP_LISTEN='true';require(process.argv[1])",path.resolve(__dirname,"../server.js")],{env:{...process.env,RESIDENTVIEW_DATA_DIR:directory,RESIDENTVIEW_STATE_KEY:crypto.randomBytes(32).toString("base64"),DEMO_MODE:"true"},encoding:"utf8"});
    assert.equal(child.status,0,child.stderr);
    assert.equal(fs.existsSync(path.join(directory,"data.json")),false);
    const encrypted=fs.readFileSync(path.join(directory,"data.enc"),"utf8");
    assert.equal(encrypted.includes("演示患者"),false);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
