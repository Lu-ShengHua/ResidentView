"use strict";
(function(root){
function electrolytePoints(labs,now=Date.now()){
 const points=[],seen=new Set();
 for(const item of labs||[]){
  const name=String(item.inspItemDesc||item.inspectionItemDesc||item.itemName||item.name||"").replace(/[★☆*\s（）()]/g,"").toLowerCase();
  if(/尿|urine|脑脊液|胸水|腹水/.test(name))continue;
  const kind=/^(?:血清|血浆|血)?(?:钠|钠离子)(?:测定)?$|^(?:sodium|na\+?)$/.test(name)?"sodium":/^(?:血清|血浆|血)?(?:钾|钾离子)(?:测定)?$|^(?:potassium|k\+?)$/.test(name)?"potassium":null;
  if(!kind)continue;
  const unit=String(item.inspResultUnitCode||item.units||item.unit||"").trim();
  if(unit&&!/^(?:mmol\s*\/\s*l|毫摩尔\s*\/\s*升|meq\s*\/\s*l)$/i.test(unit))continue;
  const raw=String(item.inspectionValue??item.inspValue??item.inspResult??item.result??"").trim();
  if(!/^\d+(?:\.\d+)?\s*[↑↓HLhl]?$/.test(raw))continue;
  const value=parseFloat(raw),base=item.reportDate||item.inspRptDate||item.inspectionDate||item.date||"",date=item.inspectionTime&&!/[T ]\d{1,2}:\d{2}/.test(base)?base+" "+item.inspectionTime:base,t=Date.parse(date);
  if(!Number.isFinite(t)||t<now-14*864e5||t>now)continue;
  const key=[kind,item.reportId||"",t,value].join("|");if(seen.has(key))continue;seen.add(key);
  points.push({kind,value,t,date,unit:"mmol/L"});
 }
 return points.sort((a,b)=>a.t-b.t);
}
function electrolyteScale(points,kind){
 const values=points.filter(p=>p.kind===kind).map(p=>p.value),defaults=kind==="sodium"?[135,145]:[3.5,5.0];
 const lo=Math.min(...defaults,...values),hi=Math.max(...defaults,...values),pad=Math.max((hi-lo)*.12,kind==="sodium"?1:.2);
 return {lo:lo-pad,hi:hi+pad};
}
root.electrolytePoints=electrolytePoints;root.electrolyteScale=electrolyteScale;
if(typeof module!=="undefined")module.exports={electrolytePoints,electrolyteScale};
})(typeof window!=="undefined"?window:globalThis);
function electrolyteChart(visible){
 const kind=metric,label=kind==='sodium'?'血钠':'血钾',range=kind==='sodium'?[135,145]:[3.5,5.0],now=Date.now(),minT=now-14*864e5;
 const series=visible.map((p,i)=>({...p,color:colors[i%colors.length],points:electrolytePoints(p.labs,now).filter(q=>q.kind===kind)})).filter(p=>p.points.length),svg=$('#chart'),{W,H}=chartDimensions(svg),L=60,R=24,T=35,B=35;
 $('#legend').innerHTML=series.map(p=>`<span data-focus="${esc(p.id)}"><i style="background:${p.color}"></i>${esc(p.name)}</span>`).join('')||`近 14 天暂无${label}检验结果`;
 const all=series.flatMap(p=>p.points),scale=electrolyteScale(all,kind),x=t=>L+(t-minT)/(now-minT)*(W-L-R),y=value=>T+(scale.hi-value)/(scale.hi-scale.lo)*(H-T-B);
 let html=`<text x="${L}" y="17" class="axis-label">${label} · mmol/L</text><text x="${W-R}" y="17" text-anchor="end" class="axis-label">正常区间 ${range[0]}–${range[1].toFixed(kind==='sodium'?0:1)} mmol/L</text><rect class="normal-range" x="${L}" y="${y(range[1])}" width="${W-L-R}" height="${y(range[0])-y(range[1])}" fill="#ddeee4" opacity=".65"/>`;
 for(const value of range)html+=`<line x1="${L}" x2="${W-R}" y1="${y(value)}" y2="${y(value)}" stroke="#9bbda9" stroke-dasharray="4 4"/><text class="axis-label" x="${W-R-4}" y="${y(value)-4}" text-anchor="end">${value.toFixed(kind==='sodium'?0:1)}</text>`;
 for(let i=0;i<5;i++){const value=scale.hi-(scale.hi-scale.lo)*i/4,yy=y(value);html+=`<line class="gridline" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text class="axis-label" x="${L-7}" y="${yy+4}" text-anchor="end">${value.toFixed(1)}</text>`;}
 for(let i=0;i<=14;i+=2){const t=minT+i*864e5,d=new Date(t);html+=`<text class="axis-label" x="${x(t)}" y="${H-10}" text-anchor="middle">${d.getMonth()+1}/${d.getDate()}</text>`;}
 if(!series.length)html+=`<text x="50%" y="50%" text-anchor="middle" class="axis-label">近 14 天暂无${label}检验结果</text>`;
 for(const p of series){html+=`<g class="patient-series" data-pid="${esc(p.id)}"><path class="series" stroke="${p.color}" d="${smoothChartPath(p.points,x,y)}"/>`;for(const q of p.points){const abnormal=q.value<range[0]||q.value>range[1],title=esc(`${p.name} ${fmt(q.date)}：${label} ${q.value} mmol/L${abnormal?'（超出正常区间）':''}`),xx=x(q.t),yy=y(q.value);html+=`<circle class="${abnormal?'electrolyte-abnormal':''}" fill="${p.color}" stroke="${abnormal?'#a27559':'#fff'}" stroke-width="${abnormal?2.5:1}" cx="${xx}" cy="${yy}" r="${abnormal?4.5:3.5}"><title>${title}</title></circle><text class="${abnormal?'electrolyte-alert-label':'value-label'}" x="${Math.max(L+12,Math.min(W-R-12,xx))}" y="${yy-9}" text-anchor="middle">${q.value}${abnormal?(q.value<range[0]?'↓':'↑'):''}</text>`;}html+='</g>';}
 svg.innerHTML=html;
 const focus=id=>{svg.querySelectorAll('.patient-series').forEach(g=>{g.classList.toggle('dim',!!id&&g.dataset.pid!==id);g.classList.toggle('focused',!!id&&g.dataset.pid===id);});document.querySelectorAll('#legend [data-focus]').forEach(g=>g.classList.toggle('dim',!!id&&g.dataset.focus!==id));},hovered=e=>e.target.closest('.patient-series')?.dataset.pid||e.target.closest('[data-focus]')?.dataset.focus;
 if(!series.some(p=>p.id===chartPinned))chartPinned=null;
 for(const el of [svg,$('#legend')]){el.onmouseover=e=>focus(hovered(e)||chartPinned);el.onmouseleave=()=>focus(chartPinned);el.onclick=e=>{const id=hovered(e);if(id){chartPinned=chartPinned===id?null:id;focus(chartPinned);}};}focus(chartPinned);
}
