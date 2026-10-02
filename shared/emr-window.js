"use strict";

function presentEmrWindow(window) {
  if (!window.isMaximized()) window.maximize();
  window.show();
  window.focus();
}

module.exports = { presentEmrWindow };
