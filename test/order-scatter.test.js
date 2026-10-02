const test=require('node:test'),assert=require('node:assert/strict');
const {normalizeOrder}=require('../public/order-model');
const {executionTimestamp,scatterLayout}=require('../public/order-scatter');
const medication=(id,date,time,extra={})=>normalizeOrder({hdcOrdId:id,orderName:'注射用示例药物 '+id,ordCatDesc:'西药',orderDate:'2026-09-20',orderTime:'06:00:00',ordExecDate:date,ordExecTime:time,medicineDosage:'2.0',medDosUnitDesc:'g',medUsageDesc:'静点',medFreqDesc:'每日1次',ordDocName:'演示医生',...extra},'short');
test('execution time combines actual MES0005 execution date and time',()=>{
 const order=medication('a','2026-09-23','16:20:30');assert.equal(order.timeline.execution,'2026-09-23 16:20:30');assert.equal(executionTimestamp(order),new Date(2026,8,23,16,20,30).getTime());assert.notEqual(executionTimestamp(order),Date.parse(order.timeline.start));
});
test('points have proportional intraday X coordinates and equal timestamps keep equal X',()=>{
 const a=medication('a','2026-09-23','08:00:00'),b=medication('b','2026-09-23','16:00:00'),c=medication('c','2026-09-23','08:00:00');
 const layout=scatterLayout([a,b,c],{dayWidth:96});const points=Object.fromEntries(layout.points.map(point=>[point.order.hdcOrdId,point]));assert.equal(points.b.x-points.a.x,32);assert.equal(points.a.x,points.c.x);assert.notEqual(points.a.y,points.c.y);
});
test('dense labels and leaders occupy disjoint envelopes without shifting time positions',()=>{
 const items=Array.from({length:30},(_,index)=>medication(String(index),'2026-09-23','08:00:00',{orderName:'很长的注射用示例药物名称用于检测文字碰撞 '+index}));const layout=scatterLayout(items);
 assert.equal(layout.points.length,30);assert.equal(new Set(layout.points.map(point=>point.x)).size,1);assert.equal(new Set(layout.points.map(point=>point.lane)).size,30);
 for(const a of layout.points)for(const b of layout.points){if(a===b)continue;assert.ok(a.lane!==b.lane||a.span.right<b.span.left||a.span.left>b.span.right);assert.ok(a.labelX+a.labelWidth<=layout.width);}
 assert.deepEqual(scatterLayout(items),layout);
});
test('sparse execution times reuse vertical lanes',()=>{
 const layout=scatterLayout([medication('a','2026-09-20','08:00:00'),medication('b','2026-09-25','08:00:00')]);assert.equal(layout.points[0].lane,layout.points[1].lane);
});
test('missing actual time or date-only executions never use prescription or planned timestamps',()=>{
 for(const order of [medication('a','',''),medication('b','2026-09-23',''),medication('c','','',{ordReqExecDate:'2026-09-23',ordReqExecTime:'08:00:00'})]){assert.ok(Number.isNaN(executionTimestamp(order)));assert.equal(scatterLayout([order]).points.length,0);}
});
