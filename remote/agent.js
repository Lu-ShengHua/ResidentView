"use strict";

const fs = require("fs");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const zlib = require("zlib");
const { encryptJson, decryptJson, patientSnapshot, commandExpired, newGroupKey, isoNow } = require("../shared/protocol");

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

function safeRead(pathname) { return pathname && fs.existsSync(pathname) ? fs.readFileSync(pathname) : undefined; }

class RemoteAgent {
  constructor({ getPatients, refreshAll, refreshPatient, log = () => {} }) {
    this.getPatients = getPatients;
    this.refreshAll = refreshAll;
    this.refreshPatient = refreshPatient;
    this.log = log;
    this.timer = null;
    this.running = false;
    this.uploading = null;
    this.revision = 0;
    this.status = { enabled:false, connected:false, lastHeartbeat:"", lastUpload:"", revision:"", lastError:"" };
  }

  config() {
    const clientCertificatePath=process.env.RELAY_CLIENT_CERT_PATH || "";
    return {
      enabled: bool(process.env.REMOTE_ENABLED),
      allowRefresh: bool(process.env.REMOTE_ALLOW_REFRESH, true),
      baseUrl: String(process.env.RELAY_AGENT_URL || "").replace(/\/$/, ""),
      mobileUrl: String(process.env.RELAY_MOBILE_URL || "").replace(/\/$/, ""),
      agentId: process.env.RELAY_AGENT_ID || "residentview-primary",
      token: process.env.RELAY_AGENT_TOKEN || "",
      groupKey: process.env.REMOTE_GROUP_KEY || "",
      keyVersion: Number(process.env.REMOTE_KEY_VERSION || 1),
      ca: safeRead(process.env.RELAY_CA_PATH),
      cert: /\.pfx$/i.test(clientCertificatePath) ? undefined:safeRead(clientCertificatePath),
      key: /\.pfx$/i.test(clientCertificatePath) ? undefined:safeRead(process.env.RELAY_CLIENT_KEY_PATH),
      pfx: /\.pfx$/i.test(clientCertificatePath) ? safeRead(clientCertificatePath):undefined,
      passphrase: process.env.RELAY_CLIENT_CERT_PASSWORD || undefined
    };
  }

  request(method, pathname, payload, timeoutMs = 35000) {
    const config = this.config();
    if (!config.baseUrl) return Promise.reject(Error("未配置跳板机地址"));
    const target = new URL(`${config.baseUrl}${pathname}`);
    const rawBody = payload === undefined ? null : Buffer.from(JSON.stringify(payload));
    const compressed = rawBody && pathname.startsWith("/v1/agent/snapshots/");
    const body = compressed ? zlib.gzipSync(rawBody) : rawBody;
    const transport = target.protocol === "https:" ? https : http;
    return new Promise((resolve, reject) => {
      const req = transport.request(target, {
        method,
        timeout: timeoutMs,
        ca: config.ca,
        cert: config.cert,
        key: config.key,
        pfx: config.pfx,
        passphrase: config.passphrase,
        rejectUnauthorized: target.protocol === "https:",
        headers: {
          "Accept":"application/json",
          "Authorization":`Bearer ${config.token}`,
          "X-ResidentView-Agent":config.agentId,
          ...(body ? { "Content-Type":"application/json", "Content-Length":body.length, ...(compressed ? {"Content-Encoding":"gzip"}:{}) } : {})
        }
      }, response => {
        const chunks = [];
        let size = 0;
        response.on("data", chunk => { size += chunk.length; if (size <= 30 * 1024 * 1024) chunks.push(chunk); else req.destroy(Error("跳板机响应超过限制")); });
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed = {};
          try { parsed = text ? JSON.parse(text) : {}; } catch { return reject(Error("跳板机返回了无效 JSON")); }
          if (response.statusCode < 200 || response.statusCode >= 300) return reject(Error(parsed.error || `跳板机请求失败 (${response.statusCode})`));
          resolve(parsed);
        });
      });
      req.on("timeout", () => req.destroy(Error("跳板机请求超时")));
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  }

  ensureKey() {
    const config = this.config();
    if (!config.groupKey) throw Error("未生成远程数据密钥；请在设置中重新启用远程访问");
    return config;
  }

  async heartbeat() {
    const config = this.config();
    const result = await this.request("POST", "/v1/agent/heartbeat", { agentId:config.agentId, time:isoNow(), revision:this.status.revision });
    this.status = { ...this.status, enabled:true, connected:true, lastHeartbeat:isoNow(), lastError:"" };
    return result;
  }

  async uploadSnapshot(reason = "change") {
    if (this.uploading) return this.uploading;
    this.uploading = (async () => {
      const config = this.ensureKey();
      const revision = `${Date.now()}-${++this.revision}`;
      const snapshot = patientSnapshot(this.getPatients(), revision, { online:true, reason });
      const envelope = encryptJson(snapshot, config.groupKey, config.keyVersion);
      await this.request("PUT", `/v1/agent/snapshots/${encodeURIComponent(revision)}`, { envelope, generatedAt:snapshot.generatedAt, byteLength:Buffer.byteLength(JSON.stringify(envelope)) }, 60000);
      this.status = { ...this.status, connected:true, lastUpload:isoNow(), revision, lastError:"" };
      return { ok:true, revision };
    })().catch(error => {
      this.status = { ...this.status, connected:false, lastError:error.message };
      this.log("warn", "remote_upload_failed", { code:error.code || "REMOTE_UPLOAD", message:error.message });
      throw error;
    }).finally(() => { this.uploading = null; });
    return this.uploading;
  }

  async processCommand(item) {
    const config = this.ensureKey();
    let command;
    try { command = decryptJson(item.envelope, config.groupKey); }
    catch (error) { return this.report(item.commandId, "failed", "COMMAND_DECRYPT_FAILED"); }
    if (command.commandId !== item.commandId || commandExpired(command)) return this.report(item.commandId, "expired", "COMMAND_EXPIRED");
    if (!config.allowRefresh) return this.report(item.commandId, "failed", "REMOTE_REFRESH_DISABLED");
    await this.report(item.commandId, "running", "");
    try {
      const result = command.scope === "all" ? await this.refreshAll() : await this.refreshPatient(command.patientId);
      const failed = command.scope === "all" && Array.isArray(result) && result.some(patient => patient.lastRefreshError);
      const upload = await this.uploadSnapshot("mobile-refresh");
      return this.report(item.commandId, failed ? "partial" : "succeeded", "", upload.revision);
    } catch (error) {
      this.log("warn", "remote_refresh_failed", { commandId:item.commandId, code:error.code || "REFRESH_FAILED" });
      return this.report(item.commandId, "failed", error.code || "REFRESH_FAILED");
    }
  }

  report(commandId, status, errorCode = "", snapshotRevision = "") {
    return this.request("POST", `/v1/agent/commands/${encodeURIComponent(commandId)}/result`, { status, errorCode, snapshotRevision, time:isoNow() });
  }

  async poll() {
    const response = await this.request("GET", "/v1/agent/commands?wait=25", undefined, 32000);
    for (const item of response.commands || []) await this.processCommand(item);
  }

  async cycle() {
    if (this.running) return;
    this.running = true;
    const config = this.config();
    this.status.enabled = config.enabled;
    if (!config.enabled) { this.running = false; return; }
    try { await this.heartbeat(); await this.poll(); }
    catch (error) {
      this.status = { ...this.status, connected:false, lastError:error.message };
      this.log("warn", "remote_agent_cycle_failed", { code:error.code || "REMOTE_CONNECTION", message:error.message });
    } finally {
      this.running = false;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.cycle(), this.status.connected ? 1000 : 10000);
      this.timer.unref?.();
    }
  }

  start() { clearTimeout(this.timer); this.cycle(); }
  stop() { clearTimeout(this.timer); this.timer = null; this.status = { ...this.status, enabled:false, connected:false }; }
  reconfigure() { this.stop(); this.start(); }
  getStatus() { return { ...this.status, allowRefresh:this.config().allowRefresh, agentId:this.config().agentId }; }

  async testConnection() { await this.heartbeat(); return this.getStatus(); }

  async createPairing() {
    const config = this.ensureKey();
    const token = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    await this.request("POST", "/v1/agent/pairings", { tokenHash:crypto.createHash("sha256").update(token).digest("hex"), expiresAt });
    return { protocolVersion:1, relayUrl:config.mobileUrl || "", token, groupKey:config.groupKey, keyVersion:config.keyVersion, expiresAt };
  }

  listDevices() { return this.request("GET", "/v1/agent/devices"); }
  async revokeDevice(deviceId) {
    const existing=await this.listDevices();
    const result = await this.request("DELETE", `/v1/agent/devices/${encodeURIComponent(deviceId)}`);
    for(const device of existing.devices||[])if(device.deviceId!==deviceId)await this.request("DELETE",`/v1/agent/devices/${encodeURIComponent(device.deviceId)}`);
    process.env.REMOTE_GROUP_KEY = newGroupKey();
    process.env.REMOTE_KEY_VERSION = String(this.config().keyVersion + 1);
    return { ...result, rotatedKey:process.env.REMOTE_GROUP_KEY, keyVersion:Number(process.env.REMOTE_KEY_VERSION), rePairRequired:true };
  }
}

module.exports = { RemoteAgent, bool };
