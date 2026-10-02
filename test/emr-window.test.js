"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {presentEmrWindow} = require("../shared/emr-window");

test("EMR window is maximized before it is shown", () => {
  const calls=[];
  presentEmrWindow({isMaximized:()=>false,maximize:()=>calls.push("maximize"),show:()=>calls.push("show"),focus:()=>calls.push("focus")});
  assert.deepEqual(calls,["maximize","show","focus"]);
});

test("an already maximized EMR window is shown without changing its bounds", () => {
  const calls=[];
  presentEmrWindow({isMaximized:()=>true,maximize:()=>calls.push("maximize"),show:()=>calls.push("show"),focus:()=>calls.push("focus")});
  assert.deepEqual(calls,["show","focus"]);
});
