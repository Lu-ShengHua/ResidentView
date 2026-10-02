const test=require('node:test'),assert=require('node:assert/strict');const alerts=require('../public/notification-alerts');
const item=(name,value,extra={})=>({inspItemDesc:name,inspectionValue:value,...extra});
test('new kidney and D-dimer thresholds match the requested limits and units',()=>{
 assert.ok(alerts.specialLabAlert(item('估算肾小球滤过率',89)));assert.equal(alerts.specialLabAlert(item('估算肾小球滤过率',90)),null);
 assert.equal(alerts.specialLabAlert(item('★D-二聚体定量',38.82,{inspResultUnitCode:'mg/L FEU',inspAbnoFlag:'H',inspResultRange:'<0.50'})),null);
 assert.equal(alerts.specialLabAlert(item('D-二聚体定量',50,{unit:'mg/L FEU'})),null);assert.ok(alerts.specialLabAlert(item('D-二聚体定量',50.1,{unit:'mg/L FEU'})));
 assert.ok(alerts.specialLabAlert(item('D-二聚体定量',50001,{unit:'ng/mL FEU'})));assert.equal(alerts.specialLabAlert(item('D-二聚体定量',501,{unit:'mg/L DDU'})),null);
});
test('cardiac results use source flags or assay-specific report ranges, never fixed borrowed thresholds',()=>{
 for(const name of ['B型钠尿肽','肌钙蛋白Ⅰ（急）','肌红蛋白（急）','肌酸激酶同工酶（急）']){
  assert.equal(alerts.specialLabAlert(item(name,2,{inspAbnoFlag:'H'})).category,'cardiac');
  assert.equal(alerts.specialLabAlert(item(name,2,{inspResultRange:'0-5'})),null);
  assert.ok(alerts.specialLabAlert(item(name,6,{inspResultRange:'0-5'})));
  assert.equal(alerts.specialLabAlert(item(name,2)),null);
 }
 assert.equal(alerts.specialLabAlert(item('B型钠尿肽',69,{inspResultRange:'<100'})),null);
 assert.equal(alerts.specialLabAlert(item('肌钙蛋白Ⅰ（急）',2.5,{inspResultRange:'0-17.5'})),null);
 assert.equal(alerts.specialLabAlert(item('肌红蛋白（急）',36,{inspResultRange:'0-70'})),null);
 assert.equal(alerts.specialLabAlert(item('肌酸激酶同工酶（急）',0.2,{inspResultRange:'0-5.0'})),null);
});
test('empty selections remain empty and disabled results lose emphasis without altering the report',()=>{
 assert.equal(alerts.normalizeAlertPreferences().length,15);assert.deepEqual(alerts.normalizeAlertPreferences('[]'),[]);assert.deepEqual(alerts.normalizeAlertPreferences('["sodium","invalid","sodium"]'),['sodium']);
 const row=item('钠',130),event={type:'lab',results:[row,item('估算肾小球滤过率',70)]},before=JSON.stringify(event);
 assert.equal(alerts.specialLabAlert(row,[]),null);assert.equal(alerts.specialNotificationAlert(event,[]),null);
 assert.equal(alerts.specialNotificationAlert(event,['egfr']).category,'renal');assert.equal(JSON.stringify(event),before);
});
test('round sheet selection follows enabled metrics including new normal values',()=>{
 Object.assign(globalThis,alerts);globalThis.localStorage={getItem:()=>JSON.stringify(['egfr','troponin'])};
 try{const {selectRoundLabs}=require('../public/round-labs'),rows=selectRoundLabs({labs:[item('估算肾小球滤过率',97,{date:'2026-10-02'}),item('肌钙蛋白Ⅰ（急）',2.5,{date:'2026-10-02',inspResultRange:'0-17.5'}),item('钠',130,{date:'2026-10-02'})]});assert.equal(rows.length,2);assert.ok(rows.every(r=>['egfr','troponin'].includes(r.roundKind.key)));}finally{delete globalThis.localStorage;}
});
test('preference API exposes only normalized indicator IDs and respects an empty persisted selection',async()=>{
 const fs=require('fs'),path=require('path'),os=require('os');process.env.RESIDENTVIEW_SKIP_LISTEN='true';process.env.REMOTE_ENABLED='false';process.env.RESIDENTVIEW_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'rv-alert-api-'));process.env.UI_ALERT_METRICS='[]';const {server}=require('../server');await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const url='http://127.0.0.1:'+server.address().port+'/api/alert-preferences';assert.deepEqual(await(await fetch(url)).json(),{enabled:[]});process.env.UI_ALERT_METRICS='["egfr","bnp","invalid"]';assert.deepEqual(await(await fetch(url)).json(),{enabled:['egfr','bnp']});}finally{await new Promise(r=>server.close(r));delete process.env.UI_ALERT_METRICS;}
});
