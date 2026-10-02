"use strict";

function boolSetting(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return /^(?:true|1|yes|on)$/i.test(String(value).trim());
}

function readUiPreferences(values = {}) {
  return {
    closeDirectly: boolSetting(values.UI_CLOSE_DIRECT, false),
    startAtLogin: boolSetting(values.UI_START_AT_LOGIN, true),
    desktopPet: boolSetting(values.UI_DESKTOP_PET, false)
  };
}

module.exports = { boolSetting, readUiPreferences };
