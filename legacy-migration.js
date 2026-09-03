"use strict";
const fs = require("fs");
const path = require("path");

function parseAssignments(file) {
  try {
    return Object.fromEntries(fs.readFileSync(file, "utf8").split(/\r?\n/)
      .map(line => line.match(/^\s*([A-Z][A-Z0-9_]+)=(.*)$/)).filter(Boolean)
      .map(([, key, value]) => [key, value.trim()]));
  } catch { return {}; }
}

function validPatientFile(file) {
  try { const value = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(value) ? value.length : -1; }
  catch { return -1; }
}

function atomicCopy(source, target) {
  const temporary = `${target}.migration-${process.pid}.tmp`;
  fs.copyFileSync(source, temporary);
  fs.renameSync(temporary, target);
}

function migrateLegacy({ dataDir, legacyDirs, credentialKeys }) {
  const directories = [...new Set(legacyDirs.map(value => path.resolve(value)).filter(value => value !== path.resolve(dataDir) && fs.existsSync(value)))];
  const migratedFiles = [];
  fs.mkdirSync(dataDir, { recursive:true });

  const configTarget = path.join(dataDir, ".env");
  if (!fs.existsSync(configTarget)) {
    const source = directories.map(directory => path.join(directory, ".env")).find(fs.existsSync);
    if (source) { atomicCopy(source, configTarget); migratedFiles.push(".env"); }
  }

  const secretTarget = path.join(dataDir, "credentials.bin");
  if (!fs.existsSync(secretTarget)) {
    const source = directories.map(directory => path.join(directory, "credentials.bin")).find(fs.existsSync);
    if (source) { atomicCopy(source, secretTarget); migratedFiles.push("credentials.bin"); }
  }

  const stateJson = path.join(dataDir, "data.json"), stateEncrypted = path.join(dataDir, "data.enc");
  if (!fs.existsSync(stateJson) && !fs.existsSync(stateEncrypted)) {
    const candidates = directories.map(directory => path.join(directory, "data.json")).filter(fs.existsSync)
      .map(file => ({ file, count:validPatientFile(file), modified:fs.statSync(file).mtimeMs }))
      .filter(item => item.count >= 0)
      .sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || b.modified - a.modified);
    if (candidates[0]) { atomicCopy(candidates[0].file, stateJson); migratedFiles.push("data.json"); }
  }

  const allowed = new Set(credentialKeys), credentialFiles = [];
  for (const directory of directories) {
    for (const fixed of [".env", "ResidentView 凭据.txt"]) {
      const file = path.join(directory, fixed); if (fs.existsSync(file)) credentialFiles.push(file);
    }
    try {
      for (const entry of fs.readdirSync(directory, { withFileTypes:true })) {
        if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt")) credentialFiles.push(path.join(directory, entry.name));
      }
    } catch { /* inaccessible legacy location */ }
  }
  const credentials = {};
  for (const file of [...new Set(credentialFiles)]) {
    const parsed = parseAssignments(file), recognized = Object.keys(parsed).filter(key => allowed.has(key));
    if (recognized.length < 1) continue;
    for (const key of recognized) if (!credentials[key] && parsed[key]) credentials[key] = parsed[key];
  }
  return { credentials, migratedFiles };
}

module.exports = { migrateLegacy, parseAssignments, validPatientFile };
