const test=require('node:test'),assert=require('node:assert/strict');Object.assign(globalThis,require('../public/notification-alerts'));const {selectRoundLabs,printRoundLabItems}=require('../public/round-labs');
const lab=(name,value,day,extra={})=>({inspItemDesc:name,inspectionValue:value,reportDate:`2026-10-${String(day).padStart(2,'0')}T08:00:00`,...extra});
test('round labs keep latest targeted results and prioritize user alerts over unrelated abnormalities',()=>{
 const items=selectRoundLabs({labs:[lab('钠',130,1),lab('钠',140,2),lab('钾',3.1,1),lab('血红蛋白',80,1),lab('红细胞',3.5,2),lab('血小板',120,2),lab('HIV抗体','阳性',1),lab('渗透压',400,2,{inspAbnoFlag:'H'}),lab('谷丙转氨酶',200,2,{inspAbnoFlag:'H'})]});
 assert.equal(items.length,5);assert.ok(!items.some(x=>x.inspectionValue===130));assert.ok(items.slice(0,4).every(x=>specialLabAlert(x)));assert.ok(!items.some(x=>/渗透压|转氨酶/.test(x.inspItemDesc)));
});
test('normal targeted values fill five slots and display individual dates',()=>{
 const items=selectRoundLabs({labs:[lab('钠',140,1),lab('钾',4,2),lab('血红蛋白',100,1),lab('血小板',200,2),lab('红细胞',4,1)]});
 assert.equal(items.length,5);const html=printRoundLabItems(items);assert.match(html,/Na 140/);assert.match(html,/RBC 4/);assert.match(html,/10\/1/);assert.match(html,/10\/2/);assert.equal((html.match(/round-lab-item/g)||[]).length,5);
});
test('round print does not hide latest negative infection with historical positivity',()=>{
 const items=selectRoundLabs({labs:[lab('HIV抗体','阳性',1),lab('HIV抗体','阴性',2),lab('血红蛋白',8,2,{unit:'g/dL'})]});assert.equal(items.find(x=>x.roundKind.key==='hiv').inspectionValue,'阴性');assert.match(printRoundLabItems(items),/Hb 80↓/);
});
