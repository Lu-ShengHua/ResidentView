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
  return{first,labTitle,labDate,labValue,labUnit,labRange,labFlag,labRemark,normalizeDate,timestamp,latestFirst};
});
