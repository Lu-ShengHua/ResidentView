"use strict";

function isEmrPatientPage(value) {
  try {
    const url = new URL(value);
    return !url.username && !url.password && url.origin === "http://132.147.100.33" && /^\/EMR\/emrviewdoctor\/html\/index\.html$/i.test(url.pathname);
  } catch { return false; }
}

async function createEmrContext(patientId, env, getToken) {
  const id = String(patientId || "").trim().toUpperCase();
  if (!/^(?:M[\w-]+|\d{5,12})$/i.test(id)) throw Error("当前患者登记号无效");
  const url = String(env.EMR_WEB_BASE || "http://132.147.100.33/EMR/emrviewdoctor/html/index.html").trim();
  if (!isEmrPatientPage(url)) throw Error("EMR 地址不符合院内系统规则");
  const token = await getToken(true);
  if (!token) throw Error("EMR 授权未返回有效令牌，请检查设置中的 EMR 凭据");
  return {url,patientId:id,token,userCode:String(env.EMR_USERNAME || "").trim(),role:String(env.EMR_ROLE || "").trim(),systemCode:String(env.EMR_SYSTEM_CODE || "").trim(),hospitalCode:String(env.EMR_BUSINESS_FIELD_CODE || "").trim()};
}

module.exports = {isEmrPatientPage, createEmrContext};
