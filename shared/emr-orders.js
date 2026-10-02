"use strict";
// MES0005 uses the same pagination metadata as other EMR data-center queries.
async function fetchOrderPages(query){
 const size=100,items=[],seen=new Set();
 for(let page=1;page<=1000;page++){
  const response=await query(page,size);
  if(response?.code!==undefined&&Number(response.code)!==200)throw Error('医嘱查询失败');
  const batch=response?.rows||response?.data?.rows||response?.data||response?.result||[];
  if(!Array.isArray(batch))throw Error('医嘱响应格式不正确');
  const total=response.recordsTotal==null?NaN:Number(response.recordsTotal),pages=response.pages==null?NaN:Number(response.pages),signature=JSON.stringify(batch);
  if(batch.length&&seen.has(signature))throw Error('医嘱接口返回重复分页，请重试更新');
  seen.add(signature);items.push(...batch);
  if(Number.isFinite(pages)&&pages>0&&page>=pages){if(Number.isFinite(total)&&items.length<total)throw Error('医嘱分页返回不完整');return items;}
  if(Number.isFinite(total)&&total>=0&&items.length>=total)return items;
  if(!batch.length){if(Number.isFinite(total)&&items.length<total||Number.isFinite(pages)&&page<pages)throw Error('医嘱分页返回不完整');return items;}
  if(!Number.isFinite(total)&&!Number.isFinite(pages)&&batch.length<size)return items;
 }
 throw Error('医嘱分页超过读取上限');
}
module.exports={fetchOrderPages};
