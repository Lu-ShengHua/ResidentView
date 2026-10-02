"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("marked explanatory copy is absent from the visible interface", () => {
  const html = fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../public/workspace.css"),"utf8");
  const app = fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
  assert.ok(!html.includes("住院医师只读患者看板"));
  assert.ok(!html.includes("只导入当前住院次；门诊记录不会保存。"));
  assert.ok(!html.includes('id="mode"'));
  assert.ok(!app.includes('$("#mode").textContent'));
  assert.match(css,/#overview>\.hint\{display:none\}/);
});
