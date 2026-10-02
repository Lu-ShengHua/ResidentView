"use strict";
(function(root){
const ALERT_PREFERENCES_KEY='residentViewAlertMetrics';
const ALERT_METRICS=[
 {id:'sodium',label:'血钠',short:'Na',category:'electrolyte',rule:'<135 或 >145 mmol/L',match:/^(?:血清|血浆|血)?(?:钠|钠离子)(?:测定)?$|^(?:sodium|na\+?)$/},
 {id:'potassium',label:'血钾',short:'K',category:'electrolyte',rule:'<3.5 或 >5.0 mmol/L',match:/^(?:血清|血浆|血)?(?:钾|钾离子)(?:测定)?$|^(?:potassium|k\+?)$/},
 {id:'hemoglobin',label:'血红蛋白',short:'Hb',category:'blood',rule:'<90 g/L',match:/^(?:血红蛋白|血红蛋白浓度|血红蛋白测定|hemoglobin|hgb|hb)$/},
 {id:'redcell',label:'红细胞',short:'RBC',category:'blood',rule:'报告标为异常或超出报告参考范围',match:/^(?:红细胞|红细胞计数|红细胞数|rbc|redbloodcell(?:count)?)$/},
 {id:'platelet',label:'血小板',short:'PLT',category:'blood',rule:'<150 ×10⁹/L',match:/^(?:血小板|血小板计数|血小板数|platelet|platelets|plt)$/},
 {id:'hbv',label:'乙肝抗原',short:'乙肝抗原',category:'infection',rule:'明确阳性',match:/(?:乙肝|乙型肝炎|hepatitisb).*(?:抗原|antigen)|hbsag/},
 {id:'hcv',label:'丙肝抗原',short:'丙肝抗原',category:'infection',rule:'明确阳性',match:/(?:丙肝|丙型肝炎|hepatitisc|hcv).*(?:抗原|antigen|ag)/},
 {id:'syphilis',label:'梅毒检查',short:'梅毒',category:'infection',rule:'明确阳性',match:/梅毒|螺旋体|syphilis|treponema|^(?:tpab|tppa|tpha|rpr|trust)$/},
 {id:'hiv',label:'HIV 检查',short:'HIV',category:'infection',rule:'明确阳性',match:/艾滋|人类免疫缺陷|人免疫缺陷|hiv/},
 {id:'egfr',label:'估算肾小球滤过率',short:'eGFR',category:'renal',rule:'<90 mL/min/1.73m²',match:/估[算计]肾小球滤过率|肾小球滤过率|egfr|estimatedglomerularfiltration/},
 {id:'bnp',label:'B型钠尿肽',short:'BNP',category:'cardiac',rule:'报告标为异常或超出报告参考范围',match:/^(?:b型钠尿肽|b型脑钠肽|脑钠肽|bnp|b型钠酸肽)(?:测定)?$/},
 {id:'troponin',label:'肌钙蛋白',short:'Tn',category:'cardiac',rule:'报告标为异常或超出报告参考范围',match:/肌钙蛋白|troponin|^(?:ctni|ctnt|tni|tnt)$/},
 {id:'myoglobin',label:'肌红蛋白',short:'MYO',category:'cardiac',rule:'报告标为异常或超出报告参考范围',match:/肌红蛋白|myoglobin|^myo$/},
 {id:'ckmb',label:'肌酸激酶同工酶',short:'CK-MB',category:'cardiac',rule:'报告标为异常或超出报告参考范围',match:/肌酸激酶同工酶|肌酸激酶mb|肌酸激酶同功酶|^ck[-－]?mb/},
 {id:'ddimer',label:'D-二聚体定量',short:'D-D',category:'coagulation',rule:'>50 mg/L FEU（按指定阈值）',match:/^d[-－—]?二聚体(?:定量|测定)?$|^d[-－]?dimer/}
];
const CATEGORIES={electrolyte:'电解质提醒',blood:'血常规提醒',infection:'感染提醒',renal:'肾功能提醒',cardiac:'心肌指标提醒',coagulation:'凝血提醒'};
function normalizeAlertPreferences(value){
 if(value===undefined||value===null||value==='')return ALERT_METRICS.map(m=>m.id);
 let ids=value;if(typeof ids==='string'){try{ids=JSON.parse(ids)}catch{return ALERT_METRICS.map(m=>m.id);}}
 if(!Array.isArray(ids))return ALERT_METRICS.map(m=>m.id);
 return ALERT_METRICS.filter(m=>ids.includes(m.id)).map(m=>m.id);
}
function getAlertPreferences(){try{return normalizeAlertPreferences(root.localStorage?.getItem(ALERT_PREFERENCES_KEY))}catch{return normalizeAlertPreferences();}}
function setAlertPreferences(value){const ids=normalizeAlertPreferences(value);try{root.localStorage?.setItem(ALERT_PREFERENCES_KEY,JSON.stringify(ids))}catch{};if(root.dispatchEvent&&root.CustomEvent)root.dispatchEvent(new root.CustomEvent('residentview:alerts-changed'));return ids;}
function alertMetricEnabled(id,enabled=getAlertPreferences()){return normalizeAlertPreferences(enabled).includes(id);}
function labAlertMetric(item){const n=String(item.inspItemDesc||item.inspectionItemDesc||item.itemName||item.name||'').replace(/[★☆*\s（）()]/g,'').toLowerCase();if(/尿钠|尿钾|urine|脑脊液|胸水|腹水/.test(n))return null;return ALERT_METRICS.find(m=>m.match.test(n))||null;}
function numericLabValue(raw){const value=String(raw??'').trim();return /^\d+(?:\.\d+)?\s*[↑↓HLhl]?$/.test(value)?parseFloat(value):NaN;}
function reportAbnormal(item,value){
 const flag=[item.inspAbnoFlag,item.abnormalFlag,item.abnoFlag,item.resultFlag,item.flag,item.abnormalIndicator].filter(v=>v!==undefined&&v!==null&&String(v).trim()!=='').join(' ').trim();
 if(/异常|ABNORMAL|HIGH|LOW|(?:^|\s)[AHL](?:\s|$)|↑|↓|^(?:TRUE|1(?:\.0+)?)$/i.test(flag))return true;
 if(/^(?:正常|阴性|N|NO|FALSE|0(?:\.0+)?)$/i.test(flag))return false;
 if(!Number.isFinite(value))return false;
 const range=String(item.inspResultRange||item.inspectionResultRange||item.referenceRange||item.resultRange||item.normalRange||'').replace(/\s/g,'');
 let match=range.match(/^([+-]?\d+(?:\.\d+)?)[~～\-－—–至]([+-]?\d+(?:\.\d+)?)/);
 if(match)return value<Number(match[1])||value>Number(match[2]);
 match=range.match(/^(<=|>=|<|>|≤|≥)([+-]?\d+(?:\.\d+)?)/);if(!match)return false;
 const bound=Number(match[2]);return {'<':value>=bound,'<=':value>bound,'≤':value>bound,'>':value<=bound,'>=':value<bound,'≥':value<bound}[match[1]];
}
function specialLabAlert(item,enabled=getAlertPreferences()){
 const m=labAlertMetric(item);if(!m||!alertMetricEnabled(m.id,enabled))return null;
 const raw=String(item.inspectionValue??item.inspValue??item.inspResult??item.result??'').trim(),unit=String(item.inspResultUnitCode||item.units||item.unit||'').replace(/\s/g,'').toLowerCase();let value=numericLabValue(raw),reason='',direction='';
 if(['sodium','potassium'].includes(m.id)&&(!unit||/^(mmol\/l|meq\/l|毫摩尔\/升)$/.test(unit))){const lo=m.id==='sodium'?135:3.5,hi=m.id==='sodium'?145:5;if(value<lo){reason=m.label+'低于 '+lo;direction='low';}else if(value>hi){reason=m.label+'高于 '+hi;direction='high';}}
 if(m.id==='hemoglobin'){value=unit==='g/dl'?value*10:(!unit||unit==='g/l'?value:NaN);if(value<90){reason='血红蛋白低于 90 g/L';direction='low';}}
 if(m.id==='platelet'&&(!unit||/^(?:[×x*]?10(?:\^?9|⁹)\/l|10(?:\^?3|³)\/(?:ul|μl|µl))$/.test(unit))&&value<150){reason='血小板低于 150 ×10⁹/L';direction='low';}
 if(m.id==='egfr'&&(!unit||/^ml\/min/.test(unit))&&value<90){reason='估算肾小球滤过率低于 90';direction='low';}
 if(m.id==='ddimer'){// Normalize the requested 50 mg/L FEU limit; do not substitute the report's 0.50 limit.
 const massUnit=unit.replace(/feu/g,'');if(massUnit==='ng/ml'||massUnit==='μg/l'||massUnit==='µg/l'||massUnit==='ug/l')value/=1000;
 else if(massUnit&&!['mg/l','μg/ml','µg/ml','ug/ml'].includes(massUnit))value=NaN;
 if(/ddu/.test(unit))value=NaN;
 if(value>50){reason='D-二聚体高于 50 mg/L FEU';direction='high';}
 }
 if(['redcell','bnp','troponin','myoglobin','ckmb'].includes(m.id)&&reportAbnormal(item,value)){reason=m.label+'异常';direction=String(item.inspAbnoFlag||'').match(/LOW|L|↓/i)?'low':'abnormal';}
 if(m.category==='infection'){const result=[raw,item.inspResultDesc,item.inspResultRemarks,item.inspectionResult].filter(Boolean).join(' ');if(!/阴性|未检出|non[- ]?reactive|negative/i.test(result)&&/阳性|检出|reactive|positive|^\s*\+{1,4}\s*$/i.test(result))reason=m.label+'阳性';}
 return reason?{metricId:m.id,category:m.category,reason,value:raw,direction}:null;
}
function specialNotificationAlert(item,enabled=getAlertPreferences()){const alerts=(item.type==='lab'?item.results||[]:[]).map(v=>specialLabAlert(v,enabled)).filter(Boolean);if(!alerts.length)return null;const priority=['infection','cardiac','coagulation','renal','electrolyte','blood'];return {category:priority.find(c=>alerts.some(a=>a.category===c)),reason:[...new Set(alerts.map(a=>a.reason))].join('；'),alerts};}
const api={ALERT_METRICS,ALERT_PREFERENCES_KEY,normalizeAlertPreferences,getAlertPreferences,setAlertPreferences,alertMetricEnabled,labAlertMetric,specialLabAlert,specialNotificationAlert,notificationCategoryLabel:c=>CATEGORIES[c]||'重点提醒'};Object.assign(root,api);if(typeof module!=='undefined')module.exports=api;
if(root.document&&root.fetch){const initial=root.localStorage?.getItem(ALERT_PREFERENCES_KEY);root.fetch('/api/alert-preferences').then(r=>r.ok?r.json():null).then(data=>{if(data&&root.localStorage?.getItem(ALERT_PREFERENCES_KEY)===initial)setAlertPreferences(data.enabled)}).catch(()=>{});}
})(typeof window!=='undefined'?window:globalThis);
