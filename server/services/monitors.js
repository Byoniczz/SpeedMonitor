import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { db, getAllSettings } from '../db.js';
import { broadcastEvent } from './sse.js';
import { dispatchNotification } from './notifier.js';
import { evaluateLineOutage } from './outageTracker.js';

const execFileAsync = promisify(execFile);

const HOST_REGEX = /^[a-zA-Z0-9._:-]{1,253}$/;

export function isValidHost(host) {
  return typeof host === 'string' && HOST_REGEX.test(host) && !host.startsWith('-');
}

function parsePingOutput(output, isWin, packetCount) {
  let loss = null;
  if (isWin) {
    const m = output.match(/\((\d+(?:\.\d+)?)%\s*(?:loss|persi|perte)/i) || output.match(/(\d+(?:\.\d+)?)%/);
    if (m) loss = Number(m[1]);
  } else {
    const m = output.match(/(\d+(?:\.\d+)?)%\s*packet loss/i);
    if (m) loss = Number(m[1]);
  }

  let minMs = null;
  let avgMs = null;
  let maxMs = null;
  let jitterMs = null;

  if (isWin) {
    const rttMatch = output.match(/Minimum\s*=\s*(\d+(?:\.\d+)?)ms,\s*Maximum\s*=\s*(\d+(?:\.\d+)?)ms,\s*Average\s*=\s*(\d+(?:\.\d+)?)ms/i)
      || output.match(/Minimo\s*=\s*(\d+(?:\.\d+)?)ms,\s*Massimo\s*=\s*(\d+(?:\.\d+)?)ms,\s*Medio\s*=\s*(\d+(?:\.\d+)?)ms/i);
    if (rttMatch) {
      minMs = Number(rttMatch[1]);
      maxMs = Number(rttMatch[2]);
      avgMs = Number(rttMatch[3]);
    }
    const times = [...output.matchAll(/(?:time|tempo)[=<](\d+(?:\.\d+)?)\s*ms/gi)].map((m) => Number(m[1]));
    if (times.length > 1) {
      let diffs = 0;
      for (let i = 1; i < times.length; i++) diffs += Math.abs(times[i] - times[i - 1]);
      jitterMs = Number((diffs / (times.length - 1)).toFixed(2));
    }
    if (avgMs === null && times.length > 0) {
      minMs = Math.min(...times);
      maxMs = Math.max(...times);
      avgMs = Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(2));
    }
  } else {
    const statsMatch = output.match(/(?:rtt|round-trip)\s+min\/avg\/max\/(?:mdev|stddev)\s*=\s*([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/i);
    if (statsMatch) {
      minMs = Number(Number(statsMatch[1]).toFixed(2));
      avgMs = Number(Number(statsMatch[2]).toFixed(2));
      maxMs = Number(Number(statsMatch[3]).toFixed(2));
      jitterMs = Number(Number(statsMatch[4]).toFixed(2));
    }
  }

  if (loss === null) {
    loss = avgMs === null ? 100 : 0;
  }

  return {
    packet_loss: Number(loss.toFixed(1)),
    min_ms: minMs,
    avg_ms: avgMs,
    max_ms: maxMs,
    jitter_ms: jitterMs,
    packet_count: packetCount,
  };
}

export async function runIcmpPing(host, packetCount = 5) {
  if (!isValidHost(host)) throw new Error('Invalid host');
  const count = Math.max(1, Math.min(20, Number(packetCount) || 5));
  const isWin = process.platform === 'win32';
  const args = isWin
    ? ['-n', String(count), '-w', '1500', host]
    : ['-c', String(count), '-W', '2', '-i', '0.2', host];

  let combined = '';
  let exitErr = null;
  try {
    const { stdout, stderr } = await execFileAsync('ping', args, { timeout: count * 2500 + 4000 });
    combined = `${stdout}\n${stderr}`;
  } catch (err) {
    combined = `${err.stdout || ''}\n${err.stderr || ''}`;
    exitErr = err;
  }

  const parsed = parsePingOutput(combined, isWin, count);
  if (parsed.packet_loss === 100 && parsed.avg_ms === null && exitErr && !combined.trim()) {
    throw new Error(exitErr.message);
  }
  return { ...parsed, raw: combined.trim() };
}

function probeTcpOnce(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (ok, errMsg = null) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, rttMs: ok ? performance.now() - t0 : null, errMsg });
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false, 'Connection timed out'));
    socket.on('error', (err) => finish(false, err.message));
  });
}

export async function runTcpPing(host, port = 443, packetCount = 5) {
  if (!isValidHost(host)) throw new Error('Invalid host');
  const count = Math.max(1, Math.min(20, Number(packetCount) || 5));
  const validPort = Math.max(1, Math.min(65535, Number(port) || 443));
  const times = [];
  let failures = 0;
  let lastErr = null;

  for (let i = 0; i < count; i++) {
    const res = await probeTcpOnce(host, validPort, 2000);
    if (res.ok && res.rttMs !== null) {
      times.push(res.rttMs);
    } else {
      failures++;
      lastErr = res.errMsg;
    }
  }

  const loss = Number(((failures / count) * 100).toFixed(1));
  if (times.length === 0) {
    return {
      packet_loss: 100,
      min_ms: null,
      avg_ms: null,
      max_ms: null,
      jitter_ms: null,
      error_message: lastErr || 'All TCP probes failed',
    };
  }

  const minMs = Number(Math.min(...times).toFixed(2));
  const maxMs = Number(Math.max(...times).toFixed(2));
  const avgMs = Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(2));
  let jitterMs = 0;
  if (times.length > 1) {
    let diffs = 0;
    for (let i = 1; i < times.length; i++) diffs += Math.abs(times[i] - times[i - 1]);
    jitterMs = Number((diffs / (times.length - 1)).toFixed(2));
  }

  return {
    packet_loss: loss,
    min_ms: minMs,
    avg_ms: avgMs,
    max_ms: maxMs,
    jitter_ms: jitterMs,
    error_message: null,
  };
}

const lastMonitorStatus = new Map();
const monitorTimers = new Map();

export async function checkMonitorNow(monitor) {
  let result;
  try {
    if (monitor.type === 'tcp') {
      result = await runTcpPing(monitor.host, monitor.port, monitor.packet_count);
    } else {
      result = await runIcmpPing(monitor.host, monitor.packet_count);
    }
  } catch (err) {
    result = {
      packet_loss: 100,
      min_ms: null,
      avg_ms: null,
      max_ms: null,
      jitter_ms: null,
      error_message: err.message,
    };
  }

  let status = 'up';
  if (result.packet_loss >= 100 || result.avg_ms === null) {
    status = 'down';
  } else if (result.packet_loss > 0) {
    status = 'degraded';
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO monitor_samples (monitor_id, created_at, status, packet_loss, min_ms, avg_ms, max_ms, jitter_ms, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      monitor.id,
      now,
      status,
      result.packet_loss,
      result.min_ms,
      result.avg_ms,
      result.max_ms,
      result.jitter_ms,
      result.error_message || null
    );

  const sample = db.prepare('SELECT * FROM monitor_samples WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('monitor:sample', { monitorId: monitor.id, sample });
  evaluateLineOutage();

  const prevStatus = lastMonitorStatus.get(monitor.id);
  lastMonitorStatus.set(monitor.id, status);

  if (prevStatus && prevStatus !== status) {
    const { notifications } = getAllSettings();
    if (notifications.notifyOnMonitorDown) {
      if (status === 'down') {
        dispatchNotification(
          'monitor_down',
          `Monitor Down: ${monitor.name} (${monitor.host})`,
          `100% packet loss detected on ${monitor.host}.`
        );
      } else if (prevStatus === 'down' && status === 'up') {
        dispatchNotification(
          'monitor_recovered',
          `Monitor Recovered: ${monitor.name} (${monitor.host})`,
          `Host ${monitor.host} is back up (avg ${result.avg_ms} ms, 0% loss).`
        );
      }
    }
  }

  return sample;
}

export function reloadMonitorTimers() {
  for (const timer of monitorTimers.values()) {
    clearInterval(timer);
  }
  monitorTimers.clear();

  const monitors = db.prepare('SELECT * FROM monitors WHERE enabled = 1').all();
  for (const m of monitors) {
    const intervalMs = Math.max(15, Number(m.interval_sec) || 60) * 1000;
    const timer = setInterval(() => {
      checkMonitorNow(m).catch(() => {});
    }, intervalMs);
    monitorTimers.set(m.id, timer);
  }
}

export function startMonitors() {
  reloadMonitorTimers();
  const monitors = db.prepare('SELECT * FROM monitors WHERE enabled = 1').all();
  // Stagger initial run slightly after startup
  setTimeout(() => {
    for (const m of monitors) {
      checkMonitorNow(m).catch(() => {});
    }
  }, 1500);
}

export function listMonitorsWithStats(hours = 24) {
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const monitors = db.prepare('SELECT * FROM monitors ORDER BY id ASC').all();
  return monitors.map((m) => {
    const latest = db
      .prepare('SELECT * FROM monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(m.id);
    const agg = db
      .prepare(
        `SELECT
           COUNT(*) as samples,
           SUM(CASE WHEN status != 'down' THEN 1 ELSE 0 END) as up_samples,
           AVG(avg_ms) as avg_ms,
           AVG(packet_loss) as avg_loss,
           AVG(jitter_ms) as avg_jitter
         FROM monitor_samples
         WHERE monitor_id = ? AND created_at >= ?`
      )
      .get(m.id, since);
    const recentSamples = db
      .prepare(
        'SELECT id, created_at, status, packet_loss, avg_ms, jitter_ms FROM monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 40'
      )
      .all(m.id)
      .reverse();

    return {
      ...m,
      enabled: Boolean(m.enabled),
      latest: latest || null,
      uptime_pct: agg.samples > 0 ? Number(((agg.up_samples / agg.samples) * 100).toFixed(2)) : null,
      avg_ms: agg.avg_ms != null ? Number(agg.avg_ms.toFixed(2)) : null,
      avg_loss: agg.avg_loss != null ? Number(agg.avg_loss.toFixed(2)) : null,
      avg_jitter: agg.avg_jitter != null ? Number(agg.avg_jitter.toFixed(2)) : null,
      samples_count: agg.samples,
      history: recentSamples,
    };
  });
}
