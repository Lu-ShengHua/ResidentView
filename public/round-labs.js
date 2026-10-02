"use strict";
(function(root){
function roundLabKind(item){const m=root.labAlertMetric(item);return m?{key:m.id,label:m.short}:null;}
function roundLabDate(item){const base=item.reportDate||item.inspRptDate||item.inspectionDate||item.date||'',date=item.inspectionTime&&!/[T ]\d{1,2}:\d{2}/.test(base)?base+' '+item.inspectionTime:base;return date;}
function selectRoundLabs(patient){
 const latest=new Map();
 for(const item of patient.labs||[]){const kind=roundLabKind(item),raw=String(item.inspectionValue??item.inspValue??item.inspResult??item.result??'').trim();if(!kind||!root.alertMetricEnabled(kind.key)||!raw)continue;
 // Keep each infection assay distinct (e.g. surface/core antigen or RPR/TP antibody).
 const key=['hbv','hcv','syphilis','hiv'].includes(kind.key)?kind.key+':'+String(item.inspItemDesc||item.inspectionItemDesc||item.itemName||item.name).replace(/[★☆*\s]/g,''):kind.key;
 const time=Date.parse(roundLabDate(item))||0,prior=latest.get(key);if(!prior||time>prior.roundTime)latest.set(key,{...item,roundKind:kind,roundTime:time});
 }
 const alert=item=>root.specialLabAlert(item);
 return [...latest.values()].sort((a,b)=>Number(!!alert(b))-Number(!!alert(a))||b.roundTime-a.roundTime||a.roundKind.key.localeCompare(b.roundKind.key)).slice(0,5);
}
function printRoundLabItems(items){
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 return items.map(item=>{const kind=item.roundKind||roundLabKind(item),alert=root.specialLabAlert(item),raw=String(item.inspectionValue??item.inspValue??item.inspResult??item.result??'').trim(),date=new Date(roundLabDate(item)),stamp=Number.isFinite(date.getTime())?`${date.getMonth()+1}/${date.getDate()}`:'日期不详';
 let value=raw.replace(/\s*[↑↓HLhl]$/,'');if(/阳性|positive|reactive/i.test(raw)&&!/阴性|negative|non[- ]?reactive/i.test(raw))value='阳性';else if(/阴性|negative|non[- ]?reactive/i.test(raw))value='阴性';
 const unit=String(item.inspResultUnitCode||item.units||item.unit||'').replace(/\s/g,'').toLowerCase();if(kind.key==='hemoglobin'&&unit==='g/dl'&&Number.isFinite(Number(value)))value=String(Number(value)*10);
 const mark=alert?(alert.direction==='low'?'↓':alert.category==='infection'?'!':alert.direction==='high'?'↑':'!'):'';
 return `<span class="round-lab-item ${alert?'special-'+alert.category:''}">${escape(kind.label)} ${escape(value)}${mark} <small>(${stamp})</small></span>`;
 }).join('');
}
root.roundLabKind=roundLabKind;root.selectRoundLabs=selectRoundLabs;root.printRoundLabItems=printRoundLabItems;
if(typeof module!=='undefined')module.exports={roundLabKind,selectRoundLabs,printRoundLabItems};
})(typeof window!=='undefined'?window:globalThis);
