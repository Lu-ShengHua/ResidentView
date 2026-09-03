"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("crypto");
const {newGroupKey,encryptJson,patientSnapshot,refreshCommand}=require("../shared/protocol");

const agentBase=process.env.RELAY_TEST_AGENT_URL,mobileBase=process.env.RELAY_TEST_MOBILE_URL,agentToken=process.env.RELAY_TEST_AGENT_TOKEN||"test-token";
async function json(url,options={}){const response=await fetch(url,options),text=await response.text(),body=text?JSON.parse(text):{};assert.ok(response.ok,`${response.status}: ${text}`);return body}

test("relay transfers only encrypted snapshots and opaque refresh commands",{skip:!agentBase||!mobileBase},async()=>{
  const agentHeaders={Authorization:`Bearer ${agentToken}`,"Content-Type":"application/json","X-ResidentView-Agent":"integration"};
  await json(`${agentBase}/v1/agent/heartbeat`,{method:"POST",headers:agentHeaders,body:JSON.stringify({agentId:"integration",time:new Date().toISOString(),revision:"0"})});
  const groupKey=newGroupKey(),snapshot=patientSnapshot([{id:"MTEST",name:"脱敏演示患者"}],"integration-1"),snapshotEnvelope=encryptJson(snapshot,groupKey);
  await json(`${agentBase}/v1/agent/snapshots/integration-1`,{method:"PUT",headers:agentHeaders,body:JSON.stringify({envelope:snapshotEnvelope,generatedAt:snapshot.generatedAt,byteLength:Buffer.byteLength(JSON.stringify(snapshotEnvelope))})});
  const pairingToken=crypto.randomBytes(24).toString("base64url"),tokenHash=crypto.createHash("sha256").update(pairingToken).digest("hex");
  await json(`${agentBase}/v1/agent/pairings`,{method:"POST",headers:agentHeaders,body:JSON.stringify({tokenHash,expiresAt:new Date(Date.now()+300000).toISOString()})});
  const {privateKey,publicKey}=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"}),rawPublic=publicKey.export({format:"der",type:"spki"}).subarray(-65).toString("base64"),deviceId=`test-${crypto.randomUUID()}`;
  const paired=await json(`${mobileBase}/v1/mobile/pair`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:pairingToken,deviceId,name:"Integration iPhone",publicKey:rawPublic})});
  const signed=async(pathname,method="GET",body="")=>{const timestamp=new Date().toISOString(),nonce=crypto.randomBytes(16).toString("hex"),hash=crypto.createHash("sha256").update(body).digest("hex"),message=`${method}\n${pathname}\n${timestamp}\n${nonce}\n${hash}`,signature=crypto.sign("sha256",Buffer.from(message),{key:privateKey,dsaEncoding:"ieee-p1363"}).toString("base64");return json(`${mobileBase}${pathname}`,{method,headers:{Authorization:`Bearer ${paired.accessToken}`,"X-Device-ID":deviceId,"X-Timestamp":timestamp,"X-Nonce":nonce,"X-Signature":signature,...(body?{"Content-Type":"application/json"}:{})},body:body||undefined})};
  const downloaded=await signed("/v1/mobile/snapshot");assert.equal(downloaded.revision,"integration-1");assert.equal(JSON.stringify(downloaded).includes("脱敏演示患者"),false);
  const command=refreshCommand({deviceId,scope:"all"}),commandEnvelope=encryptJson(command,groupKey),commandBody=JSON.stringify({commandId:command.commandId,idempotencyKey:command.idempotencyKey,envelope:commandEnvelope});
  await signed("/v1/mobile/commands","POST",commandBody);
  const pending=await json(`${agentBase}/v1/agent/commands?wait=0`,{headers:agentHeaders});assert.equal(pending.commands[0].commandId,command.commandId);assert.equal(JSON.stringify(pending).includes('"scope"'),false);
  await json(`${agentBase}/v1/agent/commands/${command.commandId}/result`,{method:"POST",headers:agentHeaders,body:JSON.stringify({status:"succeeded",errorCode:"",snapshotRevision:"integration-1",time:new Date().toISOString()})});
  assert.equal((await signed(`/v1/mobile/commands/${command.commandId}`)).status,"succeeded");
});
