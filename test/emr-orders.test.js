const test=require('node:test'),assert=require('node:assert/strict');
const {fetchOrderPages}=require('../shared/emr-orders');
test('reads all medical orders across MES0005 pages',async()=>{
 const calls=[],all=Array.from({length:205},(_,i)=>({hdcOrdId:'synthetic-'+i}));const result=await fetchOrderPages(async(page,size)=>{calls.push(page);return {code:200,pages:3,recordsTotal:205,data:all.slice((page-1)*size,page*size)};});assert.equal(result.length,205);assert.deepEqual(calls,[1,2,3]);
});
test('reads full batches when no pagination metadata is available',async()=>{
 const result=await fetchOrderPages(async page=>({data:page===1?Array.from({length:100},(_,i)=>({id:i})):[{id:100}]}));assert.equal(result.length,101);
});
test('reports repeated pages and server errors instead of partial order lists',async()=>{
 await assert.rejects(fetchOrderPages(async()=>({code:200,pages:3,data:[{id:'repeat'}]})),/重复分页/);await assert.rejects(fetchOrderPages(async()=>({code:500,data:[]})),/查询失败/);
});
test('rejects truncated order pages advertised as a larger result',async()=>{
 await assert.rejects(fetchOrderPages(async()=>({code:200,pages:1,recordsTotal:101,data:[{id:'one'}]})),/不完整/);
});
