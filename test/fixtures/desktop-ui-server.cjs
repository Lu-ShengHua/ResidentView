"use strict";
const http=require("http"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,"../../public");
const date=(day=0,hour=10)=>{const d=new Date();d.setDate(d.getDate()+day);d.setHours(hour,0,0,0);return d.toISOString()};
const names=["示例患者甲","示例患者乙","示例患者丙","示例患者丁","示例患者戊","示例患者己"];
const makePatient=(index,id="M00900000"+index)=>({id,name:names[index%6],sex:index%2?"女":"男",birthDate:"1970-01-01",cmisWard:index<4?"C09":"C10",cmisBed:String(92-index*9),cmisInpNo:String(990000+index),primaryDiagnosis:["颅内动脉瘤","脑血管狭窄","颅脑损伤","脑膜瘤"][index%4],updatedAt:date(),discharged:index===5,
vitals:Array.from({length:14},(_,i)=>["temperature","heartRate","systolic","diastolic","bloodGlucose","drainage","intake","output"].map((metric,j)=>({metric,date:date(-6+Math.floor(i/2),i%2?16:8),value:+([37.5,92,139,84,12,120,1950,1450][j]+Math.sin(i*.65+index)*[1.1,18,24,15,4,50,250,350][j]).toFixed(1),unit:["℃","bpm","mmHg","mmHg","mmol/L","mL","mL","mL"][j]}))).flat(),
nursing:Array.from({length:5},(_,i)=>({source:"CMIS_NURSING",date:date(-i),recordType:i%2?"special":"general",text:i%2?"患者神志清楚，双侧瞳孔等大等圆，对光反射灵敏。持续观察生命体征，保持引流通畅。":"患者诉夜间休息尚可，无明显头痛及恶心。指导床上活动，告知预防跌倒注意事项，继续观察。",nurse:"示例护士"})),
notes:[{title:"入院记录",date:date(-6),text:"主诉：间断头晕一周。\n查体：神志清楚，四肢肌力正常。\n初步诊断：脑血管狭窄。"},{title:"术后首次病程记录",date:date(-3),text:"术毕安返病房，神志清楚。持续监测生命体征。"}],
orders:{long:[{orderName:"一级护理"},{orderName:"低盐低脂饮食"},{orderName:"监测血压"},{orderName:"心电监护"}],short:[{orderName:"全血细胞分析"},{orderName:"CT头部平扫"},{orderName:"血糖测定"}]},
imaging:[{examItemName:"CT头部平扫-M.",examRptDate:date(-1),diagnoseComments:"双侧大脑半球对称，脑实质密度未见明显异常。中线结构居中。\n请结合临床随访。",pacsUrl:"http://192.192.1.91/webpacs/2dimage/?checkserialnum=20260909000001"},{examItemName:"MRI颈椎平扫-M.",date:date(),pendingResultStatus:"已预约，明天 14:00–14:30"},{examItemName:"DR胸部正侧位-M.",date:date(-1),pendingResultStatus:"已查，结果未出"}],
labs:[["全血细胞分析","★白细胞计数","11.2","10⁹/L","3.5–9.5","H"],["全血细胞分析","★红细胞计数","4.52","10¹²/L","4.3–5.8","N"],["全血细胞分析","★血红蛋白","132","g/L","130–175","N"],["全血细胞分析","血小板计数","165","10⁹/L","125–350","N"],["全血细胞分析","中性粒细胞百分比","80.1","%","40–75","H"],["全血细胞分析","淋巴细胞百分比","23","%","20–50","N"],["肝肾功能","★尿素","5.2","mmol/L","3.1–8.0","N"]].map(([labGroup,name,value,unit,range,flag])=>({labGroup,name,inspectionValue:value,unit,inspResultRange:range,inspAbnoFlag:flag,reportDate:date(labGroup==="全血细胞分析"?0:-1)})),
resultNotifications:[{id:"n"+index,label:"检验回报",name:"全血细胞分析",createdAt:date(),eventDate:date()},{id:"i"+index,label:"检查状态",name:"DR胸部正侧位-M.",createdAt:date(),eventDate:date(-1)}]});
let patients=names.map((_,i)=>{
 const p=makePatient(i);
 p.remarks=[{date:date(-1).slice(0,10),text:"继续观察生命体征，核对今日检查安排。",createdAt:date(-1),updatedAt:date(-1)}];
 p.resultNotifications=[{id:"lab|fixture:"+i,type:"lab",label:"新检验结果",name:"全血细胞分析",createdAt:date(),eventDate:date(),results:p.labs.filter(x=>x.labGroup==="全血细胞分析")},
 {id:"imaging-result|fixture:"+i,type:"imaging-result",label:"新检查报告",name:p.imaging[0].examItemName,createdAt:date(),eventDate:date(-1),imaging:p.imaging[0],pacsUrl:p.imaging[0].pacsUrl}];
 return p;
});
const bridge=`window.residentView={getSettings:async()=>({values:{},savedSecrets:{},rootCredentialSaved:true,remoteStatus:{enabled:false}}),saveSettings:async()=>({verified:true}),getRemoteDevices:async()=>({devices:[]}),openLogs:async()=>{},getAppInfo:async()=>({version:"1.1.35"}),openEmr:async()=>{},openSchedule:async()=>{},openPacs:async()=>{}};`;
http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname.startsWith("/api/")){
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if(req.method==="POST"&&url.pathname==="/api/patients"){let body="";for await(const chunk of req)body+=chunk;const p=makePatient(0,JSON.parse(body).id);patients.push(p);return res.end(JSON.stringify(p))}
  if(req.method==="PUT"&&url.pathname.includes("/remarks/")){
   let body="";for await(const chunk of req)body+=chunk;
   const [, , , id, , day]=url.pathname.split("/"),p=patients.find(x=>x.id===id);
   const {updateDailyRemark}=require("../../shared/patient-remarks");
   p.remarks=updateDailyRemark(p.remarks,day,JSON.parse(body).text);return res.end(JSON.stringify({id,remarks:p.remarks}));
  }
  if(req.method==="DELETE"){patients=patients.filter(p=>p.id!==decodeURIComponent(url.pathname.split("/")[3]));res.statusCode=204;return res.end()}
  if(url.pathname.endsWith("/refresh")&&url.pathname.includes("/patients/"))return res.end(JSON.stringify(patients.find(p=>p.id===url.pathname.split("/")[3])));
  return res.end(JSON.stringify({patients,demo:true}));
 }
 if(url.pathname==="/fixture-bridge.js"){res.setHeader("Content-Type","application/javascript");return res.end(bridge)}
 const target=path.resolve(root,"."+ (url.pathname==="/"?"/index.html":url.pathname));
 if(!target.startsWith(root+path.sep)||!fs.existsSync(target)){res.statusCode=404;return res.end()}
 res.setHeader("Content-Type",({".js":"application/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml"})[path.extname(target)]||"application/octet-stream");
 let data=fs.readFileSync(target);
 if(target.endsWith("index.html"))data=data.toString().replace('<script src="/app.js">','<script src="/fixture-bridge.js"></script><script src="/app.js">');
 res.end(data);
}).listen(3199,"127.0.0.1",()=>console.log("Isolated UI fixture http://127.0.0.1:3199"));
