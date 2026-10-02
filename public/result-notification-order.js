"use strict";

function resultNotificationTimestamp(item) {
  const created = Date.parse(item?.createdAt || "");
  if (Number.isFinite(created)) return created;
  const event = Date.parse(item?.eventDate || "");
  return Number.isFinite(event) ? event : 0;
}

function sortResultNotifications(items) {
  return [...(items || [])].sort((a, b) => {
    const notificationOrder = resultNotificationTimestamp(b) - resultNotificationTimestamp(a);
    if (notificationOrder) return notificationOrder;
    const eventOrder = (Date.parse(b?.eventDate || "") || 0) - (Date.parse(a?.eventDate || "") || 0);
    if (eventOrder) return eventOrder;
    return String(b?.id || "").localeCompare(String(a?.id || ""));
  });
}

function resultNotificationGroupDate(item) {
  return item?.createdAt || item?.eventDate || "";
}

if (typeof module !== "undefined") module.exports = { resultNotificationTimestamp, sortResultNotifications, resultNotificationGroupDate };
