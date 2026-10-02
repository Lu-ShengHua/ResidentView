"use strict";

function updateDailyRemark(remarks, date, text, now = new Date().toISOString()) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("备注日期格式应为年-月-日");
  const parsed = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw Error("备注日期无效");
  if (typeof text !== "string" || !text.trim()) throw Error("请输入备注内容");
  if (text.length > 2000) throw Error("备注不能超过 2000 字");
  const current = Array.isArray(remarks) ? remarks : [];
  const prior = current.find(item => item.date === date);
  const entry = { date, text: text.trim(), createdAt: prior?.createdAt || now, updatedAt: now };
  return [...current.filter(item => item.date !== date), entry].sort((a, b) => b.date.localeCompare(a.date));
}

function preservePatientRemarks(current, updated) {
  return { ...updated, remarks: Array.isArray(current?.remarks) ? current.remarks : [] };
}

module.exports = { updateDailyRemark, preservePatientRemarks };
