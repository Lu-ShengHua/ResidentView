"use strict";
(function(root){
function executionTimestamp(order){
 const value=order.timeline.execution;
 // A date alone cannot locate an execution within that day. Never substitute
 // the prescription time or requested execution time for actual execution.
 if(!/[T ]\d{1,2}:\d{2}/.test(value||''))return NaN;
 return Date.parse(value);
}
function scatterLayout(entries,options={}){
 const left=options.left||24,right=320,header=48,laneHeight=62;
 const dated=entries.map((order,index)=>({order,index,time:executionTimestamp(order)})).filter(item=>Number.isFinite(item.time)).sort((a,b)=>a.time-b.time||a.index-b.index);
 if(!dated.length)return {points:[],days:[],width:0,height:0};
 const begin=new Date(dated[0].time);begin.setHours(0,0,0,0);const end=new Date(dated.at(-1).time);end.setHours(0,0,0,0);end.setDate(end.getDate()+1);
 const days=[];for(let day=new Date(begin);day<end;day.setDate(day.getDate()+1))days.push(new Date(day));
 const dayWidth=options.dayWidth||Math.max(100,Math.min(360,720/days.length));
 const width=left+days.length*dayWidth+right,lanes=[],points=[];
 for(const item of dated){
  const x=left+(item.time-begin.getTime())/864e5*dayWidth;
  const label=item.order.orderName.length>25?item.order.orderName.slice(0,24)+'…':item.order.orderName;
  const labelWidth=Math.min(300,Math.max(70,[...label].reduce((sum,c)=>sum+(c.charCodeAt(0)>255?12:7),0)+18));
  const labelX=x+16,span={left:x-8,right:labelX+labelWidth+8};
  // Reserve the entire point/leader/label envelope. Reuse a lane only when
  // those envelopes are separated; close or equal timestamps keep their X.
  let lane=lanes.findIndex(intervals=>intervals.every(other=>span.right<other.left||span.left>other.right));
  if(lane<0){lane=lanes.length;lanes.push([]);}lanes[lane].push(span);
  const y=header+lane*laneHeight+44;
  points.push({...item,x,y,label,labelX,labelY:y-33,labelWidth,lane,span});
 }
 return {points,days,begin,end,width,height:header+lanes.length*laneHeight+8,dayWidth,left};
}
function renderOrderScatter(orders,tips){
 const medications=orders.filter(order=>order.timeline.isMedication),other=orders.filter(order=>!order.timeline.isMedication),layout=scatterLayout(medications);
 const missing=medications.filter(order=>!Number.isFinite(executionTimestamp(order)));
 let html='<h3 id="shortOrdersHeading">短期用药</h3>';
 if(layout.points.length){
  let svg=`<svg class="short-order-scatter" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="短期用药实际执行时间散点图"><rect width="${layout.width}" height="48" fill="#f3f7f9"/>`;
  layout.days.forEach((day,index)=>{const x=layout.left+index*layout.dayWidth;svg+=`<line x1="${x}" x2="${x}" y1="48" y2="${layout.height}" stroke="#dce5eb"/><line x1="${x+layout.dayWidth/2}" x2="${x+layout.dayWidth/2}" y1="48" y2="${layout.height}" stroke="#e8edf1" stroke-dasharray="3 4"/><text x="${x+layout.dayWidth/2}" y="29" text-anchor="middle" class="order-axis">${day.getMonth()+1}/${day.getDate()}</text>`;});
  for(const p of layout.points){
   const color=MEDICATION_TYPES[p.order.timeline.drugType].color,detail=orderDetailText(p.order),tipIndex=tips.push(detail)-1;
   svg+=`<g class="short-order-point" tabindex="0" data-order-tip="${tipIndex}" data-execution-time="${p.time}" aria-label="${esc(detail)}"><title>${esc(detail)}</title><path class="short-order-leader" d="M${p.labelX} ${p.labelY+17}L${p.x+4} ${p.y-6}M${p.x+4} ${p.y-6}l1 -5M${p.x+4} ${p.y-6}l5 -1" fill="none" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/><circle cx="${p.x}" cy="${p.y}" r="4" fill="${color}"/><circle class="short-order-hit" cx="${p.x}" cy="${p.y}" r="11" fill="transparent"/><rect class="short-order-label-box" x="${p.labelX}" y="${p.labelY}" width="${p.labelWidth}" height="23" rx="5" fill="#f5f8fa"/><text class="short-order-label" x="${p.labelX+8}" y="${p.labelY+16}" fill="${color}" font-size="12">${esc(p.label)}</text></g>`;
  }
  html+=`<div class="order-timeline-scroll short-order-scroll">${svg}</svg></div>`;
 }else html+='<p class="hint">暂无有完整执行时间的短期用药</p>';
 const list=(items,title)=>items.length?`<details class="order-other" ${title==='执行时间未提供'?'open':''}><summary>${title}（${items.length}）</summary><div class="short-order-missing">${items.map(order=>{const detail=orderDetailText(order),index=tips.push(detail)-1;return `<button type="button" class="secondary" data-order-tip="${index}" aria-label="${esc(detail)}">${esc(order.orderName)}</button>`;}).join('')}</div></details>`:'';
 return html+list(missing,'执行时间未提供')+list(other,'其他短期医嘱');
}
const api={executionTimestamp,scatterLayout,renderOrderScatter};Object.assign(root,api);if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
