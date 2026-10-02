"use strict";
(function(root){
const first=(item,keys)=>{for(const k of keys){const v=item[k];if(v!==undefined&&v!==null&&String(v).trim()!=='')return String(v).trim();}return '';};
const START=['ordStartDate','ordStartDateTime','ordStartTime','ordBeginDate','ordBeginDateTime','orderStartDate','orderStartDateTime','orderStartTime','startDateTime','startDate','beginDate','beginTime','orderBeginTime','orderDate','ordDate','createDate'];
const STOP=['ordStopDate','ordStopDateTime','ordStopTime','ordEndDate','ordEndDateTime','orderStopDate','orderStopDateTime','orderStopTime','stopDateTime','stopDate','stopTime','endDateTime','endDate','endTime'];
function orderDate(item,keys,timeKeys){let date=first(item,keys),time=first(item,timeKeys);if(date&&time&&!/[T ]\d{1,2}:\d{2}/.test(date)&&/^\d{1,2}:\d{2}/.test(time))date+=' '+time;return date;}
function normalizeOrder(item,group){
 // Preserve the raw MES0005 fields for future integration work; timeline is
 // the shared UI contract. Prescribing, execution, requested execution and
 // stopping are separate events and must never be substituted for each other.
 const name=first(item,['orderName','ordName','itemName','medicalName','medicineName','drugName'])||'未命名医嘱';
 const priority=first(item,['ordPriCode']).toUpperCase(),description=first(item,['ordPriDesc']),legacy=first(item,['orderType','orderClass','longTermFlag','orderFlag']);
 const type=group||(/长期|LONG/i.test(description)||/^(?:1(?:\.0)?|L|LONG)$/.test(priority)||/长期|long|L$/i.test(legacy)?'long':'short');
 const start=orderDate(item,START,['ordStartTime','orderTime','startTime']),stop=orderDate(item,STOP,['ordStopTime','endTime']);
 const execution=orderDate(item,['ordExecDateTime','executionDateTime','executedAt','ordExecDate','executionDate'],['ordExecTime','executionTime']),plannedExecution=orderDate(item,['ordReqExecDateTime','ordReqExecDate'],['ordReqExecTime']);
 const status=first(item,['ordStatusDesc','orderStatusDesc','statusDesc','orderStatus','status']),dose=first(item,['medicineDosage','ordDose','orderDose','singleDose','doseValue','dose','dosage','drugDose']),unit=first(item,['medDosUnitDesc','ordDoseUnitDesc','ordDoseUnit','doseUnitName','doseUnit','dosageUnit','drugDoseUnit','doseUnitDesc','units','unit']);
 const route=first(item,['medUsageDesc','ordRouteDesc','ordUseDesc','routeName','administrationRouteName','adminRouteName','usageName','dosageWayName','drugUsage','orderUsageName','route']);
 const frequency=first(item,['medFreqDesc','ordFreqDesc','frequencyName','freqName','frequency','drugFreqName']),doctor=first(item,['ordDocName','ordDoctorName','ordDrName','ordDrDesc','orderDoctorName','orderingDoctorName','doctorName','createDoctorName']);
 const category=first(item,['ordCatDesc','orderCategoryName','orderClassName','itemTypeName','orderTypeName','categoryName','orderCategory','category']);
 const notDrug=/护理|检验|检查|饮食|监测|会诊|手术|换药|nursing|lab|imaging/i.test(category+' '+name);
 const drug=!notDrug&&(/药|medication|drug/i.test(category)||!!first(item,['drugCode','medicineCode','medicationId'])||!!dose||/口服|静点|静脉|肌注|皮下|滴眼|雾化|输注|iv|oral|po\b/i.test(route)||/注射|粉针|(?:片|胶囊|丸|颗粒|口服液|滴眼液|滴鼻液|喷雾剂)$/.test(name));
 const form=first(item,['medDoseFormDesc','doseFormName','dosageForm']),drugType=medicationType(name,route,form);
 const stopTime=Date.parse(stop),stopped=!!stop&&(!Number.isFinite(stopTime)||stopTime<=Date.now())||/已停|停止|停嘱|停用|已取消|已作废|终止|discontinued|stopped|cancelled|canceled/i.test(status)&&!/未停|未取消/.test(status);
 const now=Date.now(),startTime=Date.parse(start),hasStopField=STOP.some(k=>Object.prototype.hasOwnProperty.call(item,k));
 const state=stopped?'stopped':Number.isFinite(startTime)&&startTime>now?'scheduled':/^(?:执行)$|执行中|使用中|在用|生效|有效|进行中|未停|active|ongoing/i.test(status)||Number.isFinite(startTime)&&hasStopField?'active':'unknown';
 return {...item,orderName:name,group:type,timeline:{start,stop,execution,plannedExecution,state,status,dose,unit,route,frequency,doctor,isMedication:drug,category,drugType,form},count:item.count||1};
}
function medicationType(name,route='',form=''){
 const text=name.replace(/[（(][^）)]*[）)]\s*$/,'');
 // Dosage form determines the color; actual administration route stays in the tooltip.
 if(/注射|粉针|冻干/.test(text+' '+form))return 'injection';
 if(/(?:片|胶囊|丸|颗粒|口服液)$/.test(text)||/片剂|胶囊|口服/.test(form))return 'oral';
 if(/吸入|雾化/.test(text+' '+route+' '+form))return 'inhaled';
 if(/滴眼|滴鼻|喷鼻|外用|喷雾/.test(text+' '+route+' '+form))return 'topical';
 if(/口服|oral|^po$/i.test(route))return 'oral';
 if(/静点|静脉|肌注|皮下|输注|^iv$/i.test(route))return 'injection';
 return 'other';
}
const MEDICATION_TYPES={injection:{label:'注射类',color:'#568f88'},oral:{label:'口服类',color:'#7b8fb4'},inhaled:{label:'吸入类',color:'#a58aaf'},topical:{label:'外用类',color:'#b19770'},other:{label:'其他',color:'#8999a4'}};
function orderIdentity(item){
 // A re-prescription of the same medicine is a different course. Prefer the
 // verified hospital order ID; without one, include date/dose/route/frequency.
 const n=normalizeOrder(item,item.group),id=first(n,['hdcOrdId','hosOrdId','ordId','orderId','orderNo','ordNo','medicalOrderId','orderSeq']),code=first(n,['orderCode','ordItemCode','drugCode','medicineCode','itemCode']);
 if(id)return `id:${n.group}|${id}|${code||n.orderName}`;
 return `fallback:${n.group}|${n.orderName}|${n.timeline.start}|${n.timeline.dose}|${n.timeline.unit}|${n.timeline.route}|${n.timeline.frequency}`;
}
function splitOrderRecords(items){const unique=new Map;for(const raw of items||[]){const n=normalizeOrder(raw),key=orderIdentity(n);unique.set(key,normalizeOrder({...unique.get(key),...n},n.group));}const values=[...unique.values()];return {long:values.filter(n=>n.group==='long'),short:values.filter(n=>n.group==='short')};}
function mergeOrderGroups(previous,next){
 // Refresh may return only changed records. Update by identity while keeping
 // past courses; replace old name-only aggregates when detailed rows arrive.
 const unpack=source=>source&&!Array.isArray(source)?[...(source.long||[]).map(r=>normalizeOrder(r,'long')),...(source.short||[]).map(r=>normalizeOrder(r,'short'))]:(source||[]).map(r=>normalizeOrder(r,'short'));
 const fresh=unpack(next),prior=unpack(previous),unique=new Map;
 for(const n of prior){if(!n.timeline.start&&n.count>1&&fresh.some(r=>r.group===n.group&&r.orderName===n.orderName))continue;unique.set(orderIdentity(n),n);}
 for(const n of fresh){const key=orderIdentity(n),old=unique.get(key);unique.set(key,normalizeOrder({...old,...n},n.group));}const values=[...unique.values()];return {long:values.filter(r=>r.group==='long'),short:values.filter(r=>r.group==='short')};
}
function medicationRows(patient){const rows=(patient.orders?.long||[]).map(n=>normalizeOrder(n,'long'));const rank={active:0,scheduled:1,unknown:2,stopped:3},types=Object.keys(MEDICATION_TYPES);return rows.filter(n=>n.timeline.isMedication).sort((a,b)=>rank[a.timeline.state]-rank[b.timeline.state]||types.indexOf(a.timeline.drugType)-types.indexOf(b.timeline.drugType)||(Date.parse(b.timeline.start)||0)-(Date.parse(a.timeline.start)||0));}
const api={normalizeOrder,orderIdentity,splitOrderRecords,mergeOrderGroups,medicationRows,medicationType,MEDICATION_TYPES};Object.assign(root,api);if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
