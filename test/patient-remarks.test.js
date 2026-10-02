"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const { fork } = require("child_process"), { once } = require("events");
const { updateDailyRemark, preservePatientRemarks } = require("../shared/patient-remarks");

test("daily remarks retain history and replace only the selected day", () => {
  const first = updateDailyRemark([], "2026-09-08", "昨日备注", "2026-09-08T10:00:00Z");
  const second = updateDailyRemark(first, "2026-09-09", "今日备注", "2026-09-09T10:00:00Z");
  const edited = updateDailyRemark(second, "2026-09-08", "昨日补充", "2026-09-09T11:00:00Z");
  assert.equal(edited.length, 2);
  assert.equal(edited[0].text, "今日备注");
  assert.equal(edited[1].text, "昨日补充");
  assert.equal(edited[1].createdAt, "2026-09-08T10:00:00Z");
  assert.equal(first[0].text, "昨日备注");
  assert.throws(() => updateDailyRemark([], "2026-02-30", "备注"), /日期无效/);
  assert.throws(() => updateDailyRemark([], "2026-09-09", "  "), /请输入/);
  assert.throws(() => updateDailyRemark([], "2026-09-09", "字".repeat(2001)), /2000/);
});
test("a refresh finishing after a note save preserves the newer local note", () => {
  const current = {id:"M009001", remarks:[{date:"2026-09-09",text:"刷新期间新保存"}]};
  const updated = {id:"M009001", remarks:[{date:"2026-09-09",text:"旧内容"}], diagnosis:"新诊断"};
  assert.equal(preservePatientRemarks(current, updated).remarks[0].text, "刷新期间新保存");
  assert.equal(preservePatientRemarks(current, updated).diagnosis, "新诊断");
});

test("remarks persist encrypted across API refresh, write failure and restart", { timeout:20000 }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "residentview-remarks-"));
  const key = crypto.randomBytes(32).toString("base64");
  let child;
  const start = async () => {
    child = fork(path.join(__dirname, "fixtures/remarks-api-server.cjs"), [], {
      env:{...process.env, RESIDENTVIEW_DATA_DIR:directory, RESIDENTVIEW_STATE_KEY:key, DEMO_MODE:"true", REMOTE_ENABLED:"false"},
      stdio:["ignore","ignore","inherit","ipc"]
    });
    const [{port}] = await once(child, "message");
    return "http://127.0.0.1:" + port;
  };
  const stop = async () => { if (child && child.exitCode === null) { const exited=once(child,"exit");child.send("close");await exited; } };
  try {
    let base = await start();
    const send = async (route, method, body) => {
      const response = await fetch(base + route, {method,headers:{"Content-Type":"application/json"},body:body === undefined ? undefined : JSON.stringify(body)});
      return {status:response.status,body:await response.json()};
    };
    assert.equal((await send("/api/patients","POST",{id:"M009001"})).status,201);
    for(const date of ["2026-09-08","2026-09-09"])assert.equal((await send("/api/patients/M009001/remarks/"+date,"PUT",{text:"本地备注 "+date})).status,200);
    assert.equal((await send("/api/patients/M009001/refresh","POST")).body.remarks.length,2);
    assert.equal((await send("/api/refresh","POST")).body.patients[0].remarks.length,2);
    fs.mkdirSync(path.join(directory,"data.enc.tmp"));
    const failed=await send("/api/patients/M009001/remarks/2026-09-09","PUT",{text:"不应保存的内容"});
    assert.equal(failed.status,400);
    assert.equal((await send("/api/patients","GET")).body.patients[0].remarks[0].text,"本地备注 2026-09-09");
    fs.rmdirSync(path.join(directory,"data.enc.tmp"));
    const encrypted=fs.readFileSync(path.join(directory,"data.enc"),"utf8");
    assert.equal(encrypted.includes("本地备注"),false);
    await stop();
    base=await start();
    const restored=(await send("/api/patients","GET")).body.patients[0];
    assert.equal(restored.remarks.length,2);
    assert.equal(restored.remarks[0].text,"本地备注 2026-09-09");
  } finally {
    await stop();
    fs.rmSync(directory,{recursive:true,force:true});
  }
});
