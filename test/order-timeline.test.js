const test=require('node:test'),assert=require('node:assert/strict');const {normalizeOrder,splitOrderRecords,mergeOrderGroups,medicationRows}=require('../public/order-model');
const row=(id,extra={})=>({orderId:id,orderName:'示例药物',ordPriCode:'L',ordStartDate:'2026-09-20',ordStartTime:'08:30',ordStopDate:'',ordDose:2,ordDoseUnitDesc:'g',ordRouteDesc:'静脉滴注',ordFreqDesc:'每日两次',ordDrName:'示例医生',...extra});
test('EMR order fields retain separate re-prescriptions and clinical detail',()=>{
 const values=splitOrderRecords([row('a'),row('b',{ordStartDate:'2026-09-24',ordStopDate:'2026-09-27 16:00'})]);assert.equal(values.long.length,2);assert.equal(values.long[0].timeline.start,'2026-09-20 08:30');assert.equal(values.long[0].timeline.doctor,'示例医生');assert.equal(values.long[0].timeline.dose,'2');assert.equal(values.long[0].timeline.state,'active');assert.equal(values.long[1].timeline.state,'stopped');
});
test('refresh updates stops by order identity without collapsing different courses',()=>{
 const prior=splitOrderRecords([row('a'),row('b')]),fresh=splitOrderRecords([row('a',{ordStopDate:'2026-09-28 10:00'})]),merged=mergeOrderGroups(prior,fresh);assert.equal(merged.long.length,2);assert.equal(merged.long.find(r=>r.orderId==='a').timeline.state,'stopped');assert.equal(merged.long.find(r=>r.orderId==='b').timeline.state,'active');
 assert.equal(medicationRows({orders:merged})[0].orderId,'b');
});
test('fallback identity keeps separate dates, dose changes and long/short groups',()=>{
 const values=splitOrderRecords([row('',{ordStartDate:'2026-09-20'}),row('',{ordStartDate:'2026-09-21'}),row('',{ordDose:3}),row('short',{ordPriCode:'S'})]);assert.equal(values.long.length,3);assert.equal(values.short.length,1);
});
test('missing fields remain unknown and non-drug orders stay available outside medication rows',()=>{
 const values=splitOrderRecords([{orderName:'一级护理',ordPriCode:'L'},{orderName:'示例药物',ordPriCode:'L',dose:1}]);assert.equal(values.long[0].timeline.isMedication,false);assert.equal(values.long[1].timeline.state,'unknown');assert.equal(values.long[1].timeline.start,'');assert.equal(values.long[1].timeline.doctor,'');assert.equal(medicationRows({orders:values}).length,1);
});
test('scheduled future stops do not place currently active medication in discontinued group',()=>{
 const future=new Date(Date.now()+864e5).toISOString();assert.equal(normalizeOrder(row('a',{ordStopDate:future})).timeline.state,'active');
});
test('legacy name aggregates are replaced when detailed rows arrive',()=>{
 const merged=mergeOrderGroups({long:[{orderName:'示例药物',count:3}],short:[]},splitOrderRecords([row('a'),row('b')]));assert.equal(merged.long.length,2);
});
test('verified MES0005 field names map dosage, route, frequency and ordering doctor',()=>{
 const raw={hdcOrdId:'synthetic-1',hosOrdId:'synthetic-his-1',orderCode:'demo',orderName:'注射用示例药',ordPriCode:'1',ordPriDesc:'长期医嘱',ordCatDesc:'西药',orderDate:'2026-09-24',orderTime:'13:06:59',ordStopDate:'',ordStopTime:'',medicineDosage:'2.0',medDosUnitDesc:'g',medUsageDesc:'静点',medFreqDesc:'每日1次',ordDocName:'演示医生',ordStatusDesc:'执行'};
 const n=normalizeOrder(raw);assert.equal(n.group,'long');assert.equal(n.timeline.start,'2026-09-24 13:06:59');assert.equal(n.timeline.dose,'2.0');assert.equal(n.timeline.unit,'g');assert.equal(n.timeline.route,'静点');assert.equal(n.timeline.frequency,'每日1次');assert.equal(n.timeline.doctor,'演示医生');assert.equal(n.timeline.state,'active');assert.equal(n.timeline.drugType,'injection');
 const merged=mergeOrderGroups(splitOrderRecords([raw]),splitOrderRecords([{...raw,medicineDosage:'3.0',ordStopDate:'2026-09-28',ordStopTime:'16:30:00',ordStatusDesc:'停止'}]));assert.equal(merged.long.length,1);assert.equal(merged.long[0].timeline.stop,'2026-09-28 16:30:00');assert.equal(merged.long[0].timeline.state,'stopped');
});
test('dosage form colors group together while active medication remains above stopped',()=>{
 const {medicationType}=require('../public/order-model');assert.equal(medicationType('示例缓释片'),'oral');assert.equal(medicationType('示例肠溶片(厂商)'),'oral');assert.equal(medicationType('氯化钠注射液','雾化吸入'),'injection');assert.equal(medicationType('吸入用示例混悬液','雾化吸入'),'inhaled');assert.equal(medicationType('示例滴眼液','外用'),'topical');
 const patient={orders:splitOrderRecords([row('oral1',{orderName:'示例片',ordRouteDesc:'口服'}),row('inject',{orderName:'注射用示例药'}),row('oral2',{orderName:'示例缓释片',ordRouteDesc:'口服'}),row('stopped',{orderName:'注射用旧药',ordStopDate:'2026-09-25'})])};assert.deepEqual(medicationRows(patient).map(r=>r.orderId),['inject','oral1','oral2','stopped']);
});
