"use strict";
const http=require("http"),https=require("https"),zlib=require("zlib");

function decode(buffer,encoding){
  return new Promise((resolve,reject)=>{
    const done=(error,value)=>error?reject(error):resolve(value);
    if(/\bgzip\b/i.test(encoding||""))return zlib.gunzip(buffer,done);
    if(/\bdeflate\b/i.test(encoding||""))return zlib.inflate(buffer,done);
    if(/\bbr\b/i.test(encoding||"")&&zlib.brotliDecompress)return zlib.brotliDecompress(buffer,done);
    resolve(buffer);
  });
}

function fetchCompat(input,options={},redirects=0){
  const url=input instanceof URL?input:new URL(input),transport=url.protocol==="https:"?https:http;
  return new Promise((resolve,reject)=>{
    const headers={...(options.headers||{})};
    let body=options.body;
    if(body instanceof URLSearchParams)body=body.toString();
    if(body!==undefined&&body!==null&&!Buffer.isBuffer(body))body=String(body);
    if(body!==undefined&&body!==null&&!Object.keys(headers).some(key=>key.toLowerCase()==="content-length"))headers["Content-Length"]=Buffer.byteLength(body);
    const request=transport.request(url,{method:options.method||"GET",headers},response=>{
      const status=response.statusCode||0,location=response.headers.location;
      if(location&&[301,302,303,307,308].includes(status)&&redirects<5){
        response.resume();
        const next=new URL(location,url),switchToGet=status===303||((status===301||status===302)&&String(options.method||"GET").toUpperCase()==="POST");
        return resolve(fetchCompat(next,switchToGet?{...options,method:"GET",body:undefined}:{...options},redirects+1));
      }
      const chunks=[];
      response.on("data",chunk=>chunks.push(chunk));
      response.on("error",reject);
      response.on("end",async()=>{
        try{
          const buffer=await decode(Buffer.concat(chunks),response.headers["content-encoding"]);
          const text=()=>Promise.resolve(buffer.toString("utf8"));
          resolve({ok:status>=200&&status<300,status,statusText:response.statusMessage||"",headers:response.headers,url:String(url),text,json:async()=>JSON.parse(await text())});
        }catch(error){reject(error)}
      });
    });
    request.on("error",error=>{if(!error.cause)error.cause={code:error.code||""};reject(error)});
    if(body!==undefined&&body!==null)request.write(body);
    request.end();
  });
}

module.exports=fetchCompat;
