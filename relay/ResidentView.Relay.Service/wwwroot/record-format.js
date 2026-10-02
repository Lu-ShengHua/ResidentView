(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.ResidentViewRecordFormat=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  const first=(item,fields)=>{for(const field of fields){const value=item?.[field];if(value!==undefined&&value!==null&&String(value).trim())return value}return ""};
  const labTitle=item=>String(first(item,["inspItemDesc","inspectionItemDesc","inspItemName","inspectionItemName","testItemName","resultItemName","itemName","itemDesc","projectName","assayName","indicatorName","title","name"])|| (item?.inspItemCode?`检验项目 ${item.inspItemCode}`:"未命名检验"));
  const labDate=item=>first(item,["reportDate","inspRptDate","inspectionDateTime","resultDate","date"])||[item?.inspectionDate,item?.inspectionTime].filter(Boolean).join(" ");
  const labValue=item=>first(item,["inspectionValue","inspValue","inspectionResult","inspResult","resultValue","result","value"]);
  const labUnit=item=>first(item,["inspResultUnitCode","inspectionUnit","resultUnit","units","unit"]);
  const labRange=item=>first(item,["inspResultRange","inspectionResultRange","referenceRange","resultRange","normalRange"]);
  const labFlag=item=>first(item,["inspAbnoFlag","abnormalFlag","abnoFlag","resultFlag","flag","abnormalIndicator"]);
  const labRemark=item=>first(item,["inspResultRemarks","inspectionRemarks","resultRemarks","inspResultDesc","remark","comments"]);
  const labAbnormalFlag=item=>[item?.inspAbnoFlag,item?.abnormalFlag,item?.abnoFlag,item?.resultFlag,item?.flag,item?.abnormalIndicator].filter(value=>value!==undefined&&value!==null&&String(value).trim()!=="").join(" ").trim();
  const isAbnormalLab=item=>{
    const flag=labAbnormalFlag(item);
    if(!flag||/^(?:正常|阴性|N|NO|FALSE|0(?:\.0+)?)$/i.test(flag))return false;
    return /异常|阳性|ABNORMAL|HIGH|LOW|(?:^|\s)[AH]|(?:^|\s)L(?:\s|$)|↑|↓|超出|偏高|偏低|^(?:TRUE|1(?:\.0+)?)$/i.test(flag);
  };
  const normalizeDate=value=>{
    if(value===undefined||value===null||String(value).trim()==="")return "";
    const text=String(value).trim()
      .replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/,"$1-$2-$3")
      .replace(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/,"$1-$2-$3");
    return text;
  };
  const timestamp=value=>{
    const normalized=normalizeDate(value);
    if(!normalized)return Number.NEGATIVE_INFINITY;
    const result=new Date(normalized).getTime();
    return Number.isFinite(result)?result:Number.NEGATIVE_INFINITY;
  };
  const latestFirst=(records,dateGetter)=>{
    const getter=typeof dateGetter==="function"?dateGetter:item=>first(item,["date","orderDate","examRptDate","reportDate","inspRptDate","inspectionDateTime","resultDate"])||[item?.inspectionDate,item?.inspectionTime].filter(Boolean).join(" ");
    return (Array.isArray(records)?records:[]).map((item,index)=>({item,index,time:timestamp(getter(item))})).sort((a,b)=>b.time-a.time||a.index-b.index).map(entry=>entry.item);
  };
  const labGroups=records=>{
    const available=(Array.isArray(records)?records:[]).filter(item=>labTitle(item)!=="未命名检验"||String(labValue(item)).trim());
    const groups=new Map;
    for(const item of available){
      const date=labDate(item),title=String(item?.labGroup||item?.reportName||"检验结果"),key=String(item?.reportId||`${title}|${normalizeDate(date).slice(0,10)}`);
      const group=groups.get(key)||{key,title,date,items:[]};
      group.items.push(item);
      if(timestamp(date)>timestamp(group.date))group.date=date;
      groups.set(key,group);
    }
    return [...groups.values()].sort((a,b)=>timestamp(b.date)-timestamp(a.date)).map(group=>({...group,abnormalCount:group.items.filter(isAbnormalLab).length,items:group.items.map((item,index)=>({item,index,abnormal:isAbnormalLab(item)})).sort((a,b)=>Number(b.abnormal)-Number(a.abnormal)||a.index-b.index).map(entry=>entry.item)}));
  };
  return{first,labTitle,labDate,labValue,labUnit,labRange,labFlag,labRemark,labAbnormalFlag,isAbnormalLab,labGroups,normalizeDate,timestamp,latestFirst};
});
