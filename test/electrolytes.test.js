const test=require('node:test'),assert=require('node:assert/strict');
const {electrolytePoints,electrolyteScale}=require('../public/electrolytes');
const now=Date.parse('2026-10-02T12:00:00+08:00');
const lab=(name,value,days=1,extra={})=>({inspItemDesc:name,inspectionValue:value,reportDate:new Date(now-days*864e5).toISOString(),inspResultUnitCode:'mmol/L',...extra});
test('electrolytes retain sparse and same-day readings within 14 days without inventing measurements',()=>{
 const rows=[lab('★钠',140,13),lab('血清钾','4.2↑',2),lab('钾',4.8,1),lab('钠',139,1),lab('钠',138,15),lab('钾',4,-1),lab('钠','未检出'),lab('钾','<2'),lab('尿钠',80),lab('血糖',9),lab('钠',140,1,{inspResultUnitCode:'mg/dL'})];
 const points=electrolytePoints(rows,now);assert.equal(points.length,4);assert.deepEqual(points.map(p=>p.kind),['sodium','potassium','potassium','sodium']);assert.equal(points[1].value,4.2);
 assert.equal(electrolytePoints([rows[0],rows[0]],now).length,1);
});
test('electrolyte axes have independent bounds and expand for actual extreme values',()=>{
 const points=electrolytePoints([lab('钠',160),lab('钾',2.1)],now),na=electrolyteScale(points,'sodium'),k=electrolyteScale(points,'potassium');
 assert.ok(na.hi>160&&na.lo<135);assert.ok(k.lo<2.1&&k.hi>5.0);assert.ok(k.hi<10);
});
test('electrolytes support alternate EMR fields and preserve distinct times',()=>{
 const points=electrolytePoints([{itemName:'Na+',result:'141',date:'2026-10-01',inspectionTime:'08:00',unit:'mEq/L'},{inspectionItemDesc:'potassium',inspValue:4,inspectionDate:'2026-10-01',inspectionTime:'16:00'}],now);
 assert.equal(points.length,2);assert.ok(points[0].t<points[1].t);
});
