import { getAllSettings } from '../db.js';

let timer = null;
let status = {
  lastSentAt: null,
  lastOk: null,
  lastStatusCode: null,
  lastError: null,
};

export function getHeartbeatStatus() {
  return status;
}

export async function pingHeartbeatUrl(overrideUrl) {
  const { heartbeat } = getAllSettings();
  const targetUrl = String(overrideUrl || heartbeat?.url || '').trim();
  if (!targetUrl) {
    throw new Error('Heartbeat URL is not configured');
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error('Invalid Heartbeat URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Heartbeat URL must start with https:// or http://');
  }

  const now = new Date().toISOString();
  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      headers: { 'User-Agent': 'SpeedMonitor-Heartbeat/1.0' },
      signal: AbortSignal.timeout(8_000),
    });
    status = {
      lastSentAt: now,
      lastOk: res.ok,
      lastStatusCode: res.status,
      lastError: res.ok ? null : `HTTP ${res.status}`,
    };
    return status;
  } catch (err) {
    status = {
      lastSentAt: now,
      lastOk: false,
      lastStatusCode: null,
      lastError: err.message,
    };
    return status;
  }
}

export function reloadHeartbeatScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  const { heartbeat } = getAllSettings();
  if (!heartbeat?.enabled || !heartbeat?.url?.trim()) return;

  const intervalMs = Math.max(15, Math.min(3600, Number(heartbeat.intervalSec) || 60)) * 1000;
  timer = setInterval(() => {
    pingHeartbeatUrl().catch(() => {});
  }, intervalMs);

  // Send an initial heartbeat shortly after boot/save
  setTimeout(() => {
    pingHeartbeatUrl().catch(() => {});
  }, 2000).unref();
}
