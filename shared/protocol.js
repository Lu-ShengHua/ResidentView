"use strict";

const crypto = require("crypto");

const PROTOCOL_VERSION = 1;
const SNAPSHOT_SCHEMA_VERSION = 1;
const MAX_ENVELOPE_BYTES = 25 * 1024 * 1024;
const COMMAND_TTL_MS = 15 * 60 * 1000;

function isoNow() { return new Date().toISOString(); }
function randomId() { return crypto.randomUUID(); }
function newGroupKey() { return crypto.randomBytes(32).toString("base64"); }

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function validateGroupKey(key) {
  const bytes = Buffer.from(String(key || ""), "base64");
  if (bytes.length !== 32) throw Error("Group key must contain 32 bytes");
  return bytes;
}

function encryptJson(value, groupKey, keyVersion = 1) {
  const plaintext = Buffer.from(canonicalJson(value), "utf8");
  if (plaintext.length > MAX_ENVELOPE_BYTES) throw Error("Snapshot exceeds the 25 MiB limit");
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", validateGroupKey(groupKey), nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    protocolVersion: PROTOCOL_VERSION,
    cryptoVersion: 1,
    keyVersion,
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authenticationTag: cipher.getAuthTag().toString("base64"),
    contentHash: sha256(plaintext)
  };
}

function decryptJson(envelope, groupKey) {
  if (Number(envelope?.protocolVersion) !== PROTOCOL_VERSION || Number(envelope?.cryptoVersion) !== 1) throw Error("Unsupported encrypted envelope version");
  const decipher = crypto.createDecipheriv("aes-256-gcm", validateGroupKey(groupKey), Buffer.from(envelope.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.authenticationTag, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
  if (sha256(plaintext) !== envelope.contentHash) throw Error("Encrypted envelope hash mismatch");
  return JSON.parse(plaintext.toString("utf8"));
}

function patientSnapshot(patients, revision, sourceStatus = {}) {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    revision: String(revision),
    generatedAt: isoNow(),
    sourceStatus: { online:true, ...sourceStatus },
    patients: Array.isArray(patients) ? patients : []
  };
}

function refreshCommand({ commandId = randomId(), deviceId, scope, patientId = "", requestedAt = isoNow(), idempotencyKey = randomId() }) {
  if (!deviceId) throw Error("deviceId is required");
  if (!new Set(["patient", "all"]).has(scope)) throw Error("scope must be patient or all");
  if (scope === "patient" && !patientId) throw Error("patientId is required for a patient refresh");
  return { schemaVersion:1, commandId, deviceId, scope, patientId:scope === "patient" ? patientId : "", requestedAt, idempotencyKey };
}

function commandExpired(command, now = Date.now()) {
  const requested = Date.parse(command?.requestedAt || 0);
  return !Number.isFinite(requested) || now - requested > COMMAND_TTL_MS;
}

module.exports = { PROTOCOL_VERSION, SNAPSHOT_SCHEMA_VERSION, MAX_ENVELOPE_BYTES, COMMAND_TTL_MS, isoNow, randomId, newGroupKey, canonicalJson, sha256, encryptJson, decryptJson, patientSnapshot, refreshCommand, commandExpired };
