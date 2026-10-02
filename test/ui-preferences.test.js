"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boolSetting, readUiPreferences } = require("../shared/ui-preferences");

test("界面选项使用与现有行为一致的默认值", () => {
  assert.deepEqual(readUiPreferences({}), {
    closeDirectly: false,
    startAtLogin: true,
    desktopPet: false
  });
});

test("界面选项可以解析保存后的字符串布尔值", () => {
  assert.deepEqual(readUiPreferences({
    UI_CLOSE_DIRECT: "true",
    UI_START_AT_LOGIN: "false",
    UI_DESKTOP_PET: "1"
  }), {
    closeDirectly: true,
    startAtLogin: false,
    desktopPet: true
  });
  assert.equal(boolSetting("on"), true);
  assert.equal(boolSetting("no", true), false);
});
