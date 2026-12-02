import express from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
import {
  db,
  deleteSpeedtest,
  getAllSettings,
  getSpeedtestById,
  getSpeedtestStats,
  listSpeedtests,
  pruneOldData,
  updateSettings,
} from '../db.js';
import { detectCapabilities, listOoklaServers } from '../engines/index.js';
import { executeSpeedtest, getNextRunIso, getRunState, reloadScheduler } from '../services/scheduler.js';
import { checkMonitorNow, isValidHost, listMonitorsWithStats, reloadMonitorTimers } from '../services/monitors.js';
import { dispatchNotification, listNotificationLogs } from '../services/notifier.js';
import { runDnsDiagnostic, runPingDiagnostic, runTracerouteDiagnostic } from '../services/diagnostics.js';
import { addSseClient } from '../services/sse.js';
import { normalizeScheduleConfig, previewScheduleNextRuns } from '../services/scheduleHelper.js';
import {
  executeTracerouteJob,
  listTracerouteJobsWithRuns,
  reloadTracerouteSchedules,
} from '../services/tracerouteScheduler.js';
import {
  checkDnsMonitorNow,
  listDnsMonitorsWithStats,
  reloadDnsMonitorTimers,
} from '../services/dnsMonitors.js';
import { listOutagesAndIp } from '../services/outageTracker.js';
import { reloadBriefingScheduler, sendBriefingNow } from '../services/briefing.js';
import { getHeartbeatStatus, pingHeartbeatUrl, reloadHeartbeatScheduler } from '../services/heartbeat.js';
import {
  deleteBenchmarkBatch,
  getBenchmarkState,
  listBenchmarkBatches,
  runMultiServerBenchmark,
} from '../services/benchmark.js';

const router = express.Router();

const SESSION_KEY = config.authPassword
  ? crypto.createHash('sha256').update(config.authPassword).digest('hex')
  : crypto.randomBytes(32).toString('hex');

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      map[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return map;
}

function signToken() {
  const exp = Date.now() + 7 * 86400 * 1000;
  const payload = String(exp);
  const sig = crypto.createHmac('sha256', SESSION_KEY).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_KEY).update(payload).digest('hex');
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(payload) > Date.now();
}

function rangeToSinceIso(range) {
  const now = Date.now();
  const hoursMap = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 };
  const hours = hoursMap[range];
  return hours ? new Date(now - hours * 3600 * 1000).toISOString() : null;
}

// Public health & auth endpoints
router.get('/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString(), running: Boolean(getRunState()) });
});

router.get('/auth/status', (req, res) => {
  if (!config.authPassword) {
    return res.json({ authRequired: false, authenticated: true });
  }
  const cookies = parseCookies(req);
  res.json({
    authRequired: true,
    authenticated: verifyToken(cookies.sm_session),
  });
});

router.post('/auth/login', (req, res) => {
  if (!config.authPassword) {
    return res.json({ ok: true });
  }
  const { password } = req.body || {};
  if (typeof password !== 'string' || password !== config.authPassword) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  const token = signToken();
  res.setHeader(
    'Set-Cookie',
    `sm_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}`
  );
  res.json({ ok: true });
});

router.post('/auth/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'sm_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

// Home Assistant REST sensor endpoint (supports optional Bearer / ?token= when AUTH_PASSWORD is set)
router.get('/ha/sensors', (req, res) => {
  if (config.authPassword) {
    const cookies = parseCookies(req);
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const queryTok = String(req.query.token || '').trim();
    const ok = verifyToken(cookies.sm_session) || bearer === config.authPassword || queryTok === config.authPassword;
    if (!ok) return res.status(401).json({ error: 'Unauthorized' });
  }

  const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const stats24h = getSpeedtestStats(since24h, 'all');
  const latest = db.prepare('SELECT * FROM speedtests ORDER BY created_at DESC LIMIT 1').get() || null;
  const settings = getAllSettings();
  const monitors = listMonitorsWithStats(24);
  const dnsMonitors = listDnsMonitorsWithStats(24);
  const outageInfo = listOutagesAndIp(5);

  const monitorsUp = monitors.filter((m) => m.latest?.status === 'up' || m.latest?.status === 'degraded').length;
  const monitorsDown = monitors.filter((m) => m.latest?.status === 'down').length;
  const dnsUp = dnsMonitors.filter((m) => m.latest?.status === 'up').length;

  const slaDl =
    settings.sla?.enabled && settings.sla.contractDownloadMbps > 0 && stats24h.avg_download != null
      ? Number(((stats24h.avg_download / settings.sla.contractDownloadMbps) * 100).toFixed(1))
      : null;
  const slaUl =
    settings.sla?.enabled && settings.sla.contractUploadMbps > 0 && stats24h.avg_upload != null
      ? Number(((stats24h.avg_upload / settings.sla.contractUploadMbps) * 100).toFixed(1))
      : null;

  res.json({
    status: outageInfo.activeOutage ? 'outage' : latest?.status || 'unknown',
    line_online: !outageInfo.activeOutage,
    active_outage: Boolean(outageInfo.activeOutage),
    last_test_at: latest?.created_at || null,
    engine: latest?.engine || settings.engine,
    download_mbps: latest?.download_mbps ?? null,
    upload_mbps: latest?.upload_mbps ?? null,
    ping_ms: latest?.ping_ms ?? null,
    jitter_ms: latest?.jitter_ms ?? null,
    packet_loss: latest?.packet_loss ?? null,
    download_latency_ms: latest?.download_latency_ms ?? null,
    upload_latency_ms: latest?.upload_latency_ms ?? null,
    bufferbloat_grade: latest?.bufferbloat_grade ?? null,
    server_name: latest?.server_name ?? null,
    isp: latest?.isp ?? null,
    external_ip: outageInfo.currentIp?.ip || latest?.external_ip || null,
    avg_24h_download_mbps: stats24h.avg_download != null ? Number(stats24h.avg_download.toFixed(2)) : null,
    avg_24h_upload_mbps: stats24h.avg_upload != null ? Number(stats24h.avg_upload.toFixed(2)) : null,
    avg_24h_ping_ms: stats24h.avg_ping != null ? Number(stats24h.avg_ping.toFixed(2)) : null,
    sla_download_pct: slaDl,
    sla_upload_pct: slaUl,
    monitors_total: monitors.length,
    monitors_up: monitorsUp,
    monitors_down: monitorsDown,
    dns_monitors_total: dnsMonitors.length,
    dns_monitors_up: dnsUp,
  });
});

// Auth gate for all remaining /api endpoints when AUTH_PASSWORD is set
router.use((req, res, next) => {
  if (!config.authPassword) return next();
  const cookies = parseCookies(req);
  if (verifyToken(cookies.sm_session)) return next();
  return res.status(401).json({ error: 'Unauthorized' });
});

// SSE real-time stream
router.get('/events', (_req, res) => {
  addSseClient(res);
});

// Dashboard overview
router.get('/dashboard', (req, res) => {
  const range = String(req.query.range || '7d');
  const engine = String(req.query.engine || 'all');
  const sinceIso = rangeToSinceIso(range);

  const stats = getSpeedtestStats(sinceIso, engine);
  const clauses = ["status = 'success'"];
  const params = [];
  if (sinceIso) {
    clauses.push('created_at >= ?');
    params.push(sinceIso);
  }
  if (engine && engine !== 'all') {
    clauses.push('engine = ?');
    params.push(engine);
  }
  const chartPoints = db
    .prepare(
      `SELECT id, created_at, engine, download_mbps, upload_mbps, ping_ms, jitter_ms, packet_loss, server_name, download_latency_ms, upload_latency_ms, bufferbloat_grade
       FROM speedtests
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at ASC
       LIMIT 500`
    )
    .all(...params);

  // Build 24-hour saturation heatmap (00..23 local server hour)
  const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, dlSum: 0, ulSum: 0, pingSum: 0, count: 0 }));
  for (const p of chartPoints) {
    const h = new Date(p.created_at).getHours();
    const b = buckets[h];
    if (!b || p.download_mbps == null) continue;
    b.dlSum += p.download_mbps;
    b.ulSum += p.upload_mbps || 0;
    b.pingSum += p.ping_ms || 0;
    b.count += 1;
  }
  const hourlyHeatmap = buckets.map((b) => ({
    hour: b.hour,
    count: b.count,
    avgDownload: b.count ? Number((b.dlSum / b.count).toFixed(1)) : null,
    avgUpload: b.count ? Number((b.ulSum / b.count).toFixed(1)) : null,
    avgPing: b.count ? Number((b.pingSum / b.count).toFixed(1)) : null,
  }));

  const monitors = listMonitorsWithStats(24);
  const settings = getAllSettings();
  const outageInfo = listOutagesAndIp(8);

  const sla = {
    enabled: Boolean(settings.sla?.enabled),
    contractDownloadMbps: settings.sla?.contractDownloadMbps || 1000,
    contractUploadMbps: settings.sla?.contractUploadMbps || 300,
    downloadPct:
      settings.sla?.enabled && settings.sla.contractDownloadMbps > 0 && stats.avg_download != null
        ? Number(((stats.avg_download / settings.sla.contractDownloadMbps) * 100).toFixed(1))
        : null,
    uploadPct:
      settings.sla?.enabled && settings.sla.contractUploadMbps > 0 && stats.avg_upload != null
        ? Number(((stats.avg_upload / settings.sla.contractUploadMbps) * 100).toFixed(1))
        : null,
  };

  res.json({
    stats,
    chartPoints,
    hourlyHeatmap,
    sla,
    outageState: {
      activeOutage: outageInfo.activeOutage,
      currentIp: outageInfo.currentIp,
      recentOutages: outageInfo.outages,
    },
    monitors,
    currentRun: getRunState(),
    nextRun: getNextRunIso(),
    thresholds: settings.thresholds,
    activeEngine: settings.engine,
  });
});

// Speedtests CRUD & runner
router.get('/speedtests', (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const engine = req.query.engine ? String(req.query.engine) : 'all';
  const status = req.query.status ? String(req.query.status) : 'all';
  const sinceIso = req.query.range ? rangeToSinceIso(String(req.query.range)) : null;

  res.json(listSpeedtests({ limit, offset, engine, status, sinceIso }));
});

router.get('/speedtests/export', (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  const { items } = listSpeedtests({ limit: 5000, offset: 0 });

  if (format === 'json') {
    res.setHeader('Content-Disposition', 'attachment; filename="speedmonitor-export.json"');
    return res.json(items);
  }

  const cols = [
    'id',
    'created_at',
    'engine',
    'status',
    'trigger_type',
    'download_mbps',
    'upload_mbps',
    'ping_ms',
    'jitter_ms',
    'packet_loss',
    'server_name',
    'server_location',
    'isp',
    'external_ip',
    'result_url',
    'error_message',
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [cols.join(','), ...items.map((row) => cols.map((c) => esc(row[c])).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="speedmonitor-export.csv"');
  res.send(lines.join('\n'));
});

router.get('/speedtests/:id', (req, res) => {
  const item = getSpeedtestById(Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Speedtest not found' });
  res.json(item);
});

router.delete('/speedtests/:id', (req, res) => {
  const ok = deleteSpeedtest(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'Speedtest not found' });
  res.json({ ok: true });
});

router.post('/speedtests/run', async (req, res) => {
  const engine = req.body?.engine ? String(req.body.engine) : undefined;
  const serverId = req.body?.serverId !== undefined && req.body?.serverId !== null ? String(req.body.serverId).trim() : undefined;
  if (getRunState()) {
    return res.status(409).json({ error: 'A speedtest is already running', currentRun: getRunState() });
  }
  // Fire and return immediately; live updates flow over SSE
  executeSpeedtest({ trigger: 'manual', engine, serverId: serverId || undefined }).catch(() => {});
  res.status(202).json({ started: true });
});

// Engine capabilities & servers
router.get('/engines/capabilities', async (_req, res) => {
  const caps = await detectCapabilities();
  res.json(caps);
});

router.get('/engines/ookla/servers', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const servers = await listOoklaServers(q);
    res.json({ servers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Favorite Speedtest Servers
router.get('/favorites/servers', (_req, res) => {
  const settings = getAllSettings();
  res.json({ favorites: settings.favoriteServers || [] });
});

router.post('/favorites/servers', (req, res) => {
  const { id, name, location = '', country = '', engine = 'ookla' } = req.body || {};
  const cleanId = String(id || '').trim();
  if (!cleanId) return res.status(400).json({ error: 'Server id is required' });

  const settings = getAllSettings();
  const list = Array.isArray(settings.favoriteServers) ? [...settings.favoriteServers] : [];
  const existingIdx = list.findIndex((s) => String(s.id) === cleanId && (s.engine || 'ookla') === engine);
  const entry = {
    id: cleanId,
    name: String(name || `Server #${cleanId}`).slice(0, 100),
    location: String(location || '').slice(0, 80),
    country: String(country || '').slice(0, 60),
    engine: engine === 'librespeed' ? 'librespeed' : 'ookla',
  };

  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.push(entry);
  }
  const updated = updateSettings({ favoriteServers: list });
  res.json({ favorites: updated.favoriteServers });
});

router.delete('/favorites/servers/:id', (req, res) => {
  const targetId = String(req.params.id || '').trim();
  const engine = req.query.engine ? String(req.query.engine) : null;
  const settings = getAllSettings();
  const list = (settings.favoriteServers || []).filter(
    (s) => !(String(s.id) === targetId && (!engine || (s.engine || 'ookla') === engine))
  );
  const updated = updateSettings({ favoriteServers: list });
  res.json({ favorites: updated.favoriteServers });
});

// Continuous Packet Loss / Latency Monitors
router.get('/monitors', (req, res) => {
  const hours = Math.max(1, Math.min(168, Number(req.query.hours) || 24));
  res.json({ monitors: listMonitorsWithStats(hours) });
});

router.post('/monitors', (req, res) => {
  const { name, host, type = 'icmp', port = 443, interval_sec = 60, packet_count = 5 } = req.body || {};
  if (!name || !isValidHost(host)) {
    return res.status(400).json({ error: 'Valid name and host are required' });
  }
  const safeType = type === 'tcp' ? 'tcp' : 'icmp';
  const safePort = Math.max(1, Math.min(65535, Number(port) || 443));
  const safeInterval = Math.max(15, Math.min(3600, Number(interval_sec) || 60));
  const safeCount = Math.max(1, Math.min(20, Number(packet_count) || 5));

  const info = db
    .prepare(
      'INSERT INTO monitors (name, host, type, port, interval_sec, packet_count, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
    )
    .run(String(name).slice(0, 80), host, safeType, safePort, safeInterval, safeCount, new Date().toISOString());

  const monitor = db.prepare('SELECT * FROM monitors WHERE id = ?').get(info.lastInsertRowid);
  reloadMonitorTimers();
  checkMonitorNow(monitor).catch(() => {});
  res.status(201).json({ monitor });
});

router.patch('/monitors/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Monitor not found' });

  const body = req.body || {};
  const name = body.name ? String(body.name).slice(0, 80) : existing.name;
  const host = body.host ? body.host : existing.host;
  if (!isValidHost(host)) return res.status(400).json({ error: 'Invalid host' });
  const type = body.type ? (body.type === 'tcp' ? 'tcp' : 'icmp') : existing.type;
  const port = body.port != null ? Math.max(1, Math.min(65535, Number(body.port) || 443)) : existing.port;
  const interval_sec =
    body.interval_sec != null ? Math.max(15, Math.min(3600, Number(body.interval_sec) || 60)) : existing.interval_sec;
  const packet_count =
    body.packet_count != null ? Math.max(1, Math.min(20, Number(body.packet_count) || 5)) : existing.packet_count;
  const enabled = body.enabled != null ? (body.enabled ? 1 : 0) : existing.enabled;

  db.prepare(
    'UPDATE monitors SET name = ?, host = ?, type = ?, port = ?, interval_sec = ?, packet_count = ?, enabled = ? WHERE id = ?'
  ).run(name, host, type, port, interval_sec, packet_count, enabled, id);

  reloadMonitorTimers();
  const updated = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id);
  res.json({ monitor: updated });
});

router.delete('/monitors/:id', (req, res) => {
  const id = Number(req.params.id);
  const changes = db.prepare('DELETE FROM monitors WHERE id = ?').run(id).changes;
  if (!changes) return res.status(404).json({ error: 'Monitor not found' });
  reloadMonitorTimers();
  res.json({ ok: true });
});

router.post('/monitors/:id/check', async (req, res) => {
  const id = Number(req.params.id);
  const monitor = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id);
  if (!monitor) return res.status(404).json({ error: 'Monitor not found' });
  const sample = await checkMonitorNow(monitor);
  res.json({ sample });
});

router.get('/monitors/:id/samples', (req, res) => {
  const id = Number(req.params.id);
  const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 120));
  const samples = db
    .prepare('SELECT * FROM monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(id, limit)
    .reverse();
  res.json({ samples });
});

// Network Diagnostics Tools
router.post('/diagnostics/ping', async (req, res) => {
  try {
    const data = await runPingDiagnostic(req.body || {});
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/diagnostics/traceroute', async (req, res) => {
  try {
    const data = await runTracerouteDiagnostic(req.body || {});
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/diagnostics/dns', async (req, res) => {
  try {
    const data = await runDnsDiagnostic(req.body || {});
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Schedule preview helper
router.post('/schedule/preview', (req, res) => {
  const preview = previewScheduleNextRuns(req.body?.scheduleConfig || req.body, 3);
  res.json(preview);
});

// Scheduled Traceroutes
router.get('/traceroutes', (_req, res) => {
  res.json({ jobs: listTracerouteJobsWithRuns() });
});

router.post('/traceroutes', (req, res) => {
  const { name, host, max_hops = 20, enabled = true, scheduleConfig } = req.body || {};
  if (!name || !isValidHost(host)) {
    return res.status(400).json({ error: 'Valid name and host are required' });
  }
  const safeHops = Math.max(1, Math.min(30, Number(max_hops) || 20));
  const normalizedSched = normalizeScheduleConfig(scheduleConfig);
  const preview = previewScheduleNextRuns(normalizedSched, 1);
  if (!preview.valid) {
    return res.status(400).json({ error: `Invalid schedule: ${preview.error}` });
  }

  const info = db
    .prepare(
      'INSERT INTO traceroute_jobs (name, host, max_hops, enabled, schedule_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      String(name).slice(0, 80),
      host,
      safeHops,
      enabled ? 1 : 0,
      JSON.stringify(normalizedSched),
      new Date().toISOString()
    );

  reloadTracerouteSchedules();
  const job = db.prepare('SELECT * FROM traceroute_jobs WHERE id = ?').get(info.lastInsertRowid);
  executeTracerouteJob(job, 'manual').catch(() => {});
  res.status(201).json({ job });
});

router.patch('/traceroutes/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM traceroute_jobs WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Traceroute job not found' });

  const body = req.body || {};
  const name = body.name ? String(body.name).slice(0, 80) : existing.name;
  const host = body.host ? body.host : existing.host;
  if (!isValidHost(host)) return res.status(400).json({ error: 'Invalid host' });
  const max_hops = body.max_hops != null ? Math.max(1, Math.min(30, Number(body.max_hops) || 20)) : existing.max_hops;
  const enabled = body.enabled != null ? (body.enabled ? 1 : 0) : existing.enabled;
  const schedule_json = body.scheduleConfig
    ? JSON.stringify(normalizeScheduleConfig(body.scheduleConfig))
    : existing.schedule_json;

  if (body.scheduleConfig) {
    const preview = previewScheduleNextRuns(JSON.parse(schedule_json), 1);
    if (!preview.valid) {
      return res.status(400).json({ error: `Invalid schedule: ${preview.error}` });
    }
  }

  db.prepare(
    'UPDATE traceroute_jobs SET name = ?, host = ?, max_hops = ?, enabled = ?, schedule_json = ? WHERE id = ?'
  ).run(name, host, max_hops, enabled, schedule_json, id);

  reloadTracerouteSchedules();
  const updated = db.prepare('SELECT * FROM traceroute_jobs WHERE id = ?').get(id);
  res.json({ job: updated });
});

router.delete('/traceroutes/:id', (req, res) => {
  const id = Number(req.params.id);
  const changes = db.prepare('DELETE FROM traceroute_jobs WHERE id = ?').run(id).changes;
  if (!changes) return res.status(404).json({ error: 'Traceroute job not found' });
  reloadTracerouteSchedules();
  res.json({ ok: true });
});

router.post('/traceroutes/:id/run', async (req, res) => {
  const id = Number(req.params.id);
  const job = db.prepare('SELECT * FROM traceroute_jobs WHERE id = ?').get(id);
  if (!job) return res.status(404).json({ error: 'Traceroute job not found' });
  const run = await executeTracerouteJob(job, 'manual');
  res.json({ run });
});

router.get('/traceroutes/runs/:runId', (req, res) => {
  const runId = Number(req.params.runId);
  const run = db.prepare('SELECT * FROM traceroute_runs WHERE id = ?').get(runId);
  if (!run) return res.status(404).json({ error: 'Traceroute run not found' });
  res.json({ run });
});

// Continuous DNS Monitors (UDP / TCP / DoT / DoH)
router.get('/dns-monitors', (req, res) => {
  const hours = Math.max(1, Math.min(168, Number(req.query.hours) || 24));
  res.json({ monitors: listDnsMonitorsWithStats(hours) });
});

router.post('/dns-monitors', (req, res) => {
  const {
    name,
    protocol = 'udp',
    target,
    port,
    sni = '',
    test_domain = 'cloudflare.com',
    record_type = 'A',
    interval_sec = 300,
  } = req.body || {};

  const safeProto = ['udp', 'tcp', 'dot', 'doh'].includes(protocol) ? protocol : 'udp';
  if (!name || !target) {
    return res.status(400).json({ error: 'Name and target are required' });
  }
  if (safeProto === 'doh') {
    if (!/^https?:\/\/.+/i.test(String(target))) {
      return res.status(400).json({ error: 'DoH target must be an https:// or http:// URL' });
    }
  } else if (!isValidHost(target)) {
    return res.status(400).json({ error: 'Invalid DNS server host/IP' });
  }
  if (!isValidHost(test_domain)) {
    return res.status(400).json({ error: 'Invalid test domain' });
  }

  const defaultPort = safeProto === 'dot' ? 853 : safeProto === 'doh' ? 443 : 53;
  const safePort = Math.max(1, Math.min(65535, Number(port) || defaultPort));
  const safeInterval = Math.max(15, Math.min(86400, Number(interval_sec) || 300));
  const safeType = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'].includes(record_type) ? record_type : 'A';

  const info = db
    .prepare(
      `INSERT INTO dns_monitors (name, protocol, target, port, sni, test_domain, record_type, interval_sec, enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      String(name).slice(0, 80),
      safeProto,
      String(target).trim(),
      safePort,
      String(sni || '').trim(),
      test_domain,
      safeType,
      safeInterval,
      new Date().toISOString()
    );

  const monitor = db.prepare('SELECT * FROM dns_monitors WHERE id = ?').get(info.lastInsertRowid);
  reloadDnsMonitorTimers();
  checkDnsMonitorNow(monitor).catch(() => {});
  res.status(201).json({ monitor });
});

router.patch('/dns-monitors/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM dns_monitors WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'DNS monitor not found' });

  const body = req.body || {};
  const enabled = body.enabled != null ? (body.enabled ? 1 : 0) : existing.enabled;
  const name = body.name ? String(body.name).slice(0, 80) : existing.name;
  const protocol = body.protocol && ['udp', 'tcp', 'dot', 'doh'].includes(body.protocol) ? body.protocol : existing.protocol;
  const target = body.target ? String(body.target).trim() : existing.target;
  if (protocol === 'doh') {
    if (!/^https?:\/\/.+/i.test(target)) {
      return res.status(400).json({ error: 'DoH target must be an https:// or http:// URL' });
    }
  } else if (!isValidHost(target)) {
    return res.status(400).json({ error: 'Invalid DNS server host/IP' });
  }
  const defaultPort = protocol === 'dot' ? 853 : protocol === 'doh' ? 443 : 53;
  const port = body.port != null ? Math.max(1, Math.min(65535, Number(body.port) || defaultPort)) : existing.port;
  const sni = body.sni !== undefined ? String(body.sni || '').trim() : existing.sni;
  const test_domain = body.test_domain ? String(body.test_domain).trim() : existing.test_domain;
  if (!isValidHost(test_domain)) {
    return res.status(400).json({ error: 'Invalid test domain' });
  }
  const record_type =
    body.record_type && ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'].includes(body.record_type)
      ? body.record_type
      : existing.record_type;
  const interval_sec =
    body.interval_sec != null ? Math.max(15, Math.min(86400, Number(body.interval_sec) || 300)) : existing.interval_sec;

  db.prepare(
    'UPDATE dns_monitors SET name = ?, protocol = ?, target = ?, port = ?, sni = ?, test_domain = ?, record_type = ?, interval_sec = ?, enabled = ? WHERE id = ?'
  ).run(name, protocol, target, port, sni, test_domain, record_type, interval_sec, enabled, id);

  reloadDnsMonitorTimers();
  const updated = db.prepare('SELECT * FROM dns_monitors WHERE id = ?').get(id);
  res.json({ monitor: updated });
});

router.delete('/dns-monitors/:id', (req, res) => {
  const id = Number(req.params.id);
  const changes = db.prepare('DELETE FROM dns_monitors WHERE id = ?').run(id).changes;
  if (!changes) return res.status(404).json({ error: 'DNS monitor not found' });
  reloadDnsMonitorTimers();
  res.json({ ok: true });
});

router.post('/dns-monitors/:id/check', async (req, res) => {
  const id = Number(req.params.id);
  const monitor = db.prepare('SELECT * FROM dns_monitors WHERE id = ?').get(id);
  if (!monitor) return res.status(404).json({ error: 'DNS monitor not found' });
  const sample = await checkDnsMonitorNow(monitor);
  res.json({ sample });
});

// Settings & Notifications
router.get('/settings', (_req, res) => {
  res.json({
    settings: getAllSettings(),
    nextRun: getNextRunIso(),
    heartbeatStatus: getHeartbeatStatus(),
  });
});

router.put('/settings', (req, res) => {
  const payload = { ...(req.body || {}) };
  if (payload.scheduleConfig) {
    payload.scheduleConfig = normalizeScheduleConfig(payload.scheduleConfig, payload.scheduleCron);
    const preview = previewScheduleNextRuns(payload.scheduleConfig, 1);
    if (!preview.valid) {
      return res.status(400).json({ error: `Invalid schedule: ${preview.error}` });
    }
    if (payload.scheduleConfig.mode === 'cron') {
      payload.scheduleCron = payload.scheduleConfig.cronExpr;
    }
  }
  const updated = updateSettings(payload);
  reloadScheduler();
  reloadBriefingScheduler();
  reloadHeartbeatScheduler();
  if (req.body?.retentionDays) {
    pruneOldData(updated.retentionDays);
  }
  res.json({
    settings: updated,
    nextRun: getNextRunIso(),
    heartbeatStatus: getHeartbeatStatus(),
  });
});

router.post('/heartbeat/test', async (req, res) => {
  try {
    const result = await pingHeartbeatUrl(req.body?.url);
    res.json({ result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Outages & Public IP History
router.get('/outages', (_req, res) => {
  res.json(listOutagesAndIp(30));
});

// Briefing test
router.post('/briefing/test', async (_req, res) => {
  const results = await sendBriefingNow();
  res.json({ results });
});

// Multi-server Benchmarks (isolated from speedtests historical chart)
router.get('/benchmarks', (_req, res) => {
  res.json({
    active: getBenchmarkState(),
    batches: listBenchmarkBatches(15),
  });
});

router.post('/benchmarks/run', async (req, res) => {
  const targets = req.body?.targets;
  if (!Array.isArray(targets) || targets.length === 0) {
    return res.status(400).json({ error: 'Select at least one target server' });
  }
  if (getBenchmarkState() || getRunState()) {
    return res.status(409).json({ error: 'A speedtest or benchmark is already running' });
  }
  runMultiServerBenchmark(targets).catch(() => {});
  res.status(202).json({ started: true });
});

router.delete('/benchmarks/:id', (req, res) => {
  const ok = deleteBenchmarkBatch(String(req.params.id));
  if (!ok) return res.status(404).json({ error: 'Benchmark batch not found' });
  res.json({ ok: true });
});

router.post('/notifications/test', async (req, res) => {
  const channelKey = req.body?.channelKey ? String(req.body.channelKey) : undefined;
  const results = await dispatchNotification(
    'test',
    'SpeedMonitor Test Notification',
    'Notifications are configured and working properly!',
    {},
    channelKey ? { channelKey } : {}
  );
  res.json({ results });
});

router.get('/notifications/logs', (_req, res) => {
  res.json({ logs: listNotificationLogs(30) });
});

export default router;
