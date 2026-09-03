"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { newGroupKey, encryptJson, decryptJson, patientSnapshot, refreshCommand, commandExpired, canonicalJson } = require("../shared/protocol");

test("AES-GCM envelope round trips and detects tampering", () => {
  const key = newGroupKey();
  const value = patientSnapshot([{ id:"M0001", name:"演示" }], 7);
  const envelope = encryptJson(value, key);
  assert.deepEqual(decryptJson(envelope, key), value);
  const tampered = { ...envelope, ciphertext:Buffer.from("tampered").toString("base64") };
  assert.throws(() => decryptJson(tampered, key));
});

test("canonical JSON is stable across object key order", () => {
  assert.equal(canonicalJson({ b:2, a:{ d:4, c:3 } }), canonicalJson({ a:{ c:3, d:4 }, b:2 }));
});

test("refresh commands validate scope and expiration", () => {
  assert.equal(refreshCommand({ deviceId:"phone", scope:"all" }).scope, "all");
  assert.throws(() => refreshCommand({ deviceId:"phone", scope:"patient" }));
  assert.equal(commandExpired({ requestedAt:new Date(Date.now() - 16 * 60 * 1000).toISOString() }), true);
});
