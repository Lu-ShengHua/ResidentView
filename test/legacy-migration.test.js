"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { migrateLegacy } = require("../legacy-migration");

test("legacy migration discovers credentials and chooses non-empty patient state without altering sources",()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"residentview-migration-")),target=path.join(root,"target"),oldA=path.join(root,"old-a"),oldB=path.join(root,"old-b");
  try{
    fs.mkdirSync(oldA);fs.mkdirSync(oldB);
    fs.writeFileSync(path.join(oldA,"data.json"),"[]");
    const patient='[{"id":"M0001","name":"Example"}]';fs.writeFileSync(path.join(oldB,"data.json"),patient);
    fs.writeFileSync(path.join(oldB,"旧版登录凭据.txt"),"CMIS_USERNAME=doctor\nCMIS_PASSWORD=secret\nIGNORED=value\n");
    const result=migrateLegacy({dataDir:target,legacyDirs:[oldA,oldB],credentialKeys:["CMIS_USERNAME","CMIS_PASSWORD"]});
    assert.equal(fs.readFileSync(path.join(target,"data.json"),"utf8"),patient);
    assert.equal(fs.readFileSync(path.join(oldB,"data.json"),"utf8"),patient);
    assert.deepEqual(result.credentials,{CMIS_USERNAME:"doctor",CMIS_PASSWORD:"secret"});
    assert.deepEqual(result.migratedFiles,["data.json"]);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("legacy migration never overwrites an existing target state",()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"residentview-migration-existing-")),target=path.join(root,"target"),old=path.join(root,"old");
  try{fs.mkdirSync(target);fs.mkdirSync(old);fs.writeFileSync(path.join(target,"data.json"),'[{"id":"CURRENT"}]');fs.writeFileSync(path.join(old,"data.json"),'[{"id":"OLD"}]');migrateLegacy({dataDir:target,legacyDirs:[old],credentialKeys:[]});assert.equal(JSON.parse(fs.readFileSync(path.join(target,"data.json")))[0].id,"CURRENT");}
  finally{fs.rmSync(root,{recursive:true,force:true});}
});
