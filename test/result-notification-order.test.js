"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {sortResultNotifications, resultNotificationGroupDate} = require("../public/result-notification-order");

test("newest notification is first even when its clinical result is older", () => {
  const olderNotificationForNewerResult = {id:"old",createdAt:"2026-09-15T08:00:00+08:00",eventDate:"2026-09-15 07:30"};
  const newestNotificationForOlderResult = {id:"new",createdAt:"2026-09-16T09:00:00+08:00",eventDate:"2026-09-12 10:00"};
  const ordered = sortResultNotifications([olderNotificationForNewerResult,newestNotificationForOlderResult]);
  assert.deepEqual(ordered.map(item=>item.id),["new","old"]);
  assert.equal(resultNotificationGroupDate(ordered[0]),newestNotificationForOlderResult.createdAt);
});

test("legacy notifications without createdAt fall back to result time", () => {
  const ordered = sortResultNotifications([
    {id:"first",eventDate:"2026-09-14 08:00"},
    {id:"second",eventDate:"2026-09-15 08:00"}
  ]);
  assert.deepEqual(ordered.map(item=>item.id),["second","first"]);
  assert.equal(resultNotificationGroupDate(ordered[0]),"2026-09-15 08:00");
});
