"use strict";
const RESULT_SEEN_KEY="residentViewResultNotificationsSeenAt";
const badge=document.querySelector("#badge"),status=document.querySelector("#status"),refresh=document.querySelector("#refresh"),summary=document.querySelector("#summary"),position=document.querySelector("#position");
let cachedPatients=[],updating=false,notice="",warning=false,requestRevision=0,carouselIndex=0,currentMessageKey="",paused=false;
function unreadMessages(patients=cachedPatients){
  const seen=Number(localStorage.getItem(RESULT_SEEN_KEY)||0);
  return sortResultNotifications(patients.flatMap(patient=>(patient.resultNotifications||[]).filter(item=>(Date.parse(item.createdAt)||0)>seen).map((item,index)=>({...item,patientName:patient.name||patient.id,key:patient.id+":"+(item.id||item.createdAt+":"+index)})))).filter(item=>item.type!=="lab"||specialNotificationAlert(item));
}
function unreadCount(patients=cachedPatients){const seen=Number(localStorage.getItem(RESULT_SEEN_KEY)||0);return patients.flatMap(p=>p.resultNotifications||[]).filter(item=>(Date.parse(item.createdAt)||0)>seen).length;}
function render(patients=cachedPatients){
  cachedPatients=patients;
  const messages=unreadMessages(),count=unreadCount(patients),active=patients.filter(patient=>!patient.discharged).length;
  const previousIndex=messages.findIndex(item=>item.key===currentMessageKey);
  carouselIndex=previousIndex>=0?previousIndex:0;
  const item=messages[carouselIndex];currentMessageKey=item?.key||"";
  badge.textContent=count>99?"99+":String(count);badge.classList.toggle("unread",count>0);
  const label=`新消息，${count} 条未查看`;
  document.querySelector("#openResults").setAttribute("aria-label",label);document.querySelector("#openResults").title=label;
  const alert=item?specialNotificationAlert(item):null;
  for(const category of ["electrolyte","blood","renal","cardiac","coagulation"])summary.classList.toggle("special-"+category,!!alert&&alert.category===category&&!updating&&!notice);summary.classList.toggle("special-infection",!!alert&&alert.category==="infection"&&!updating&&!notice);
  const text=updating?"正在更新…":notice||(item?`${item.patientName} · ${alert?alert.reason:item.label||"新回报"}${item.name?" · "+item.name:""}`:`${active} 位患者 · 暂无重要提醒`);
  status.textContent=text;summary.title=(item&&!updating&&!notice?"点击查看回报 · ":"拖动可移动位置 · ")+text;
  summary.classList.toggle("warning",warning&&!updating);summary.classList.toggle("has-messages",!!item&&!updating&&!notice);
  position.textContent=item&&!updating&&!notice?`${carouselIndex+1}/${messages.length}`:"";
}
function advanceMessage(){
  if(paused||updating||notice)return;
  const messages=unreadMessages();if(messages.length<2)return;
  carouselIndex=(carouselIndex+1)%messages.length;currentMessageKey=messages[carouselIndex].key;render();
}
async function load(){
  if(updating)return;const revision=++requestRevision;
  try{const data=await window.residentPet.getPatients();if(revision!==requestRevision)return;notice="";warning=false;render(data.patients||[]);}
  catch{if(revision!==requestRevision)return;notice="连接暂不可用";warning=true;render();}
}
async function openMain(section){try{await window.residentPet.openMain(section);}catch{notice="无法打开主界面";warning=true;render();}}
document.querySelector("#openMain").onclick=()=>openMain();
document.querySelector("#openResults").onclick=()=>openMain("results");
summary.onclick=()=>{if(summary.classList.contains("has-messages"))return openMain("results");};
summary.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();summary.onclick();}};
summary.onmouseenter=()=>{paused=true;};summary.onmouseleave=()=>{paused=false;};
summary.onfocus=()=>{paused=true;};summary.onblur=()=>{paused=false;};
refresh.onclick=async()=>{
  if(updating)return;updating=true;++requestRevision;notice="";warning=false;refresh.disabled=true;
  refresh.classList.add("loading");refresh.setAttribute("aria-busy","true");render();
  try{const data=await window.residentPet.refresh();cachedPatients=data.patients||[];const failed=cachedPatients.filter(patient=>patient.lastRefreshError).length;notice=failed?`${failed} 人更新失败，旧资料已保留`:"";warning=failed>0;}
  catch{notice="更新失败，请打开主界面查看";warning=true;}
  finally{updating=false;refresh.disabled=false;refresh.classList.remove("loading");refresh.setAttribute("aria-busy","false");render();}
};
window.addEventListener("storage",event=>{if(event.key===RESULT_SEEN_KEY||event.key===ALERT_PREFERENCES_KEY)render();});
// Restore the expanded window for users whose previous widget was collapsed.
window.residentPet.setCompact(false).catch(()=>{});
load();setInterval(load,15000);setInterval(advanceMessage,5000);



window.addEventListener('residentview:alerts-changed',()=>render());
