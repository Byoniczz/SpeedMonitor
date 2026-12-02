import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
const dbPath = path.join(config.dataDir, 'speedmonitor.db');

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS speedtests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    engine TEXT NOT NULL,
    status TEXT NOT NULL,
    trigger_type TEXT NOT NULL DEFAULT 'manual',
    download_mbps REAL,
    upload_mbps REAL,
    ping_ms REAL,
    jitter_ms REAL,
    packet_loss REAL,
    download_bytes INTEGER,
    upload_bytes INTEGER,
    duration_ms INTEGER,
    server_id TEXT,
    server_name TEXT,
    server_location TEXT,
    server_country TEXT,
    isp TEXT,
    external_ip TEXT,
    interface_name TEXT,
    result_url TEXT,
    error_message TEXT,
    raw_json TEXT,
    download_latency_ms REAL,
    upload_latency_ms REAL,
    bufferbloat_grade TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_speedtests_created ON speedtests(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_speedtests_engine ON speedtests(engine);

  CREATE TABLE IF NOT EXISTS monitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'icmp',
    port INTEGER NOT NULL DEFAULT 443,
    interval_sec INTEGER NOT NULL DEFAULT 60,
    packet_count INTEGER NOT NULL DEFAULT 5,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS monitor_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    packet_loss REAL NOT NULL,
    min_ms REAL,
    avg_ms REAL,
    max_ms REAL,
    jitter_ms REAL,
    error_message TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_monitor_samples_lookup ON monitor_samples(monitor_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notification_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    channel TEXT NOT NULL,
    event TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT
  );

  CREATE TABLE IF NOT EXISTS traceroute_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    max_hops INTEGER NOT NULL DEFAULT 20,
    enabled INTEGER NOT NULL DEFAULT 1,
    schedule_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS traceroute_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER REFERENCES traceroute_jobs(id) ON DELETE CASCADE,
    host TEXT NOT NULL,
    trigger_type TEXT NOT NULL DEFAULT 'scheduled',
    created_at TEXT NOT NULL,
    duration_ms INTEGER,
    hop_count INTEGER,
    reached INTEGER NOT NULL DEFAULT 0,
    hops_json TEXT,
    raw_output TEXT,
    error_message TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_traceroute_runs_job ON traceroute_runs(job_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS dns_monitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    protocol TEXT NOT NULL DEFAULT 'udp',
    target TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 53,
    sni TEXT,
    test_domain TEXT NOT NULL DEFAULT 'cloudflare.com',
    record_type TEXT NOT NULL DEFAULT 'A',
    interval_sec INTEGER NOT NULL DEFAULT 300,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS dns_monitor_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitor_id INTEGER NOT NULL REFERENCES dns_monitors(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    latency_ms REAL,
    rcode TEXT,
    answer_count INTEGER NOT NULL DEFAULT 0,
    answers_json TEXT,
    error_message TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_dns_monitor_samples_lookup ON dns_monitor_samples(monitor_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS outages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_sec INTEGER,
    reason TEXT
  );

  CREATE TABLE IF NOT EXISTS ip_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip TEXT NOT NULL,
    isp TEXT,
    detected_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS benchmark_batches (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    total_targets INTEGER NOT NULL,
    completed_targets INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'running'
  );

  CREATE TABLE IF NOT EXISTS benchmark_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id TEXT NOT NULL REFERENCES benchmark_batches(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    engine TEXT NOT NULL,
    server_id TEXT,
    server_name TEXT,
    server_location TEXT,
    status TEXT NOT NULL,
    download_mbps REAL,
    upload_mbps REAL,
    ping_ms REAL,
    jitter_ms REAL,
    packet_loss REAL,
    download_latency_ms REAL,
    upload_latency_ms REAL,
    bufferbloat_grade TEXT,
    duration_ms INTEGER,
    error_message TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_benchmark_results_batch ON benchmark_results(batch_id, id ASC);
`);

// Safe column migration for existing speedtests tables
{
  const cols = new Set(db.prepare('PRAGMA table_info(speedtests)').all().map((c) => c.name));
  if (!cols.has('download_latency_ms')) db.exec('ALTER TABLE speedtests ADD COLUMN download_latency_ms REAL;');
  if (!cols.has('upload_latency_ms')) db.exec('ALTER TABLE speedtests ADD COLUMN upload_latency_ms REAL;');
  if (!cols.has('bufferbloat_grade')) db.exec('ALTER TABLE speedtests ADD COLUMN bufferbloat_grade TEXT;');
}

export const DEFAULT_SCHEDULE_CONFIG = {
  mode: 'interval',
  intervalValue: 1,
  intervalUnit: 'hours',
  times: ['08:00', '20:00'],
  days: [0, 1, 2, 3, 4, 5, 6],
  cronExpr: '0 * * * *',
};

export const DEFAULT_SETTINGS = {
  engine: 'ookla',
  ooklaServerId: '',
  librespeedServerId: '',
  favoriteServers: [],
  iperf3Host: '',
  iperf3Port: 5201,
  scheduleEnabled: true,
  scheduleCron: '0 * * * *',
  scheduleConfig: DEFAULT_SCHEDULE_CONFIG,
  retentionDays: 90,
  language: 'it',
  sla: {
    enabled: false,
    contractDownloadMbps: 1000,
    contractUploadMbps: 300,
  },
  briefing: {
    enabled: false,
    frequency: 'daily',
    time: '08:00',
  },
  heartbeat: {
    enabled: false,
    url: '',
    intervalSec: 60,
  },
  thresholds: {
    enabled: false,
    minDownloadMbps: 100,
    minUploadMbps: 20,
    maxPingMs: 60,
    maxPacketLoss: 2,
  },
  notifications: {
    serviceUrls: '',
    smtpUrl: '',
    discordWebhook: '',
    slackWebhook: '',
    telegramBotToken: '',
    telegramChatId: '',
    ntfyUrl: '',
    ntfyTopic: '',
    gotifyUrl: '',
    gotifyToken: '',
    customWebhook: '',
    notifyOnSuccess: false,
    notifyOnThreshold: true,
    notifyOnFailure: true,
    notifyOnMonitorDown: true,
    notifyOnIpChange: true,
    notifyOnOutage: true,
    channelRules: {},
  },
};

function initDefaults() {
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, JSON.stringify(v));
  }

  const hasSeededMonitors = db.prepare("SELECT value FROM settings WHERE key = '_seeded_monitors'").get();
  if (!hasSeededMonitors) {
    const monitorCount = db.prepare('SELECT COUNT(*) as c FROM monitors').get().c;
    if (monitorCount === 0) {
      const now = new Date().toISOString();
      const insertMon = db.prepare(
        'INSERT INTO monitors (name, host, type, port, interval_sec, packet_count, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      insertMon.run('Cloudflare DNS', '1.1.1.1', 'icmp', 443, 60, 5, 1, now);
      insertMon.run('Google DNS', '8.8.8.8', 'icmp', 443, 60, 5, 1, now);
    }
    insertSetting.run('_seeded_monitors', 'true');
  }

  const hasSeededTraces = db.prepare("SELECT value FROM settings WHERE key = '_seeded_traceroutes'").get();
  if (!hasSeededTraces) {
    const traceCount = db.prepare('SELECT COUNT(*) as c FROM traceroute_jobs').get().c;
    if (traceCount === 0) {
      const defaultTraceSchedule = {
        ...DEFAULT_SCHEDULE_CONFIG,
        mode: 'interval',
        intervalValue: 6,
        intervalUnit: 'hours',
      };
      db.prepare(
        'INSERT INTO traceroute_jobs (name, host, max_hops, enabled, schedule_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run('Cloudflare Route', '1.1.1.1', 20, 1, JSON.stringify(defaultTraceSchedule), new Date().toISOString());
    }
    insertSetting.run('_seeded_traceroutes', 'true');
  }

  const hasSeededDns = db.prepare("SELECT value FROM settings WHERE key = '_seeded_dns_monitors'").get();
  if (!hasSeededDns) {
    const dnsMonCount = db.prepare('SELECT COUNT(*) as c FROM dns_monitors').get().c;
    if (dnsMonCount === 0) {
      const now = new Date().toISOString();
      const insDns = db.prepare(
        'INSERT INTO dns_monitors (name, protocol, target, port, sni, test_domain, record_type, interval_sec, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      insDns.run('Cloudflare UDP', 'udp', '1.1.1.1', 53, '', 'cloudflare.com', 'A', 300, 1, now);
      insDns.run('Cloudflare DoT', 'dot', '1.1.1.1', 853, 'cloudflare-dns.com', 'cloudflare.com', 'A', 300, 1, now);
      insDns.run('Cloudflare DoH', 'doh', 'https://cloudflare-dns.com/dns-query', 443, '', 'cloudflare.com', 'A', 300, 1, now);
      insDns.run('Google UDP', 'udp', '8.8.8.8', 53, '', 'google.com', 'A', 300, 1, now);
      insDns.run('Google DoT', 'dot', '8.8.8.8', 853, 'dns.google', 'google.com', 'A', 300, 1, now);
      insDns.run('Google DoH', 'doh', 'https://dns.google/dns-query', 443, '', 'google.com', 'A', 300, 1, now);
      insDns.run('Quad9 UDP', 'udp', '9.9.9.9', 53, '', 'quad9.net', 'A', 300, 1, now);
      insDns.run('Quad9 DoT', 'dot', '9.9.9.9', 853, 'dns.quad9.net', 'quad9.net', 'A', 300, 1, now);
      insDns.run('Quad9 DoH', 'doh', 'https://dns.quad9.net/dns-query', 443, '', 'quad9.net', 'A', 300, 1, now);
    }
    insertSetting.run('_seeded_dns_monitors', 'true');
  }
}

initDefaults();

export function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const result = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    if (!(row.key in DEFAULT_SETTINGS)) continue;
    try {
      const parsed = JSON.parse(row.value);
      if (typeof result[row.key] === 'object' && result[row.key] !== null && !Array.isArray(result[row.key])) {
        result[row.key] = { ...result[row.key], ...parsed };
      } else {
        result[row.key] = parsed;
      }
    } catch {
      // ignore malformed
    }
  }
  return result;
}

export function updateSettings(partial) {
  const current = getAllSettings();
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(partial)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    let merged = v;
    if (typeof DEFAULT_SETTINGS[k] === 'object' && DEFAULT_SETTINGS[k] !== null && !Array.isArray(DEFAULT_SETTINGS[k])) {
      merged = { ...current[k], ...v };
    }
    upsert.run(k, JSON.stringify(merged));
  }
  return getAllSettings();
}

export function insertSpeedtest(entry) {
  const stmt = db.prepare(`
    INSERT INTO speedtests (
      created_at, engine, status, trigger_type,
      download_mbps, upload_mbps, ping_ms, jitter_ms, packet_loss,
      download_bytes, upload_bytes, duration_ms,
      server_id, server_name, server_location, server_country,
      isp, external_ip, interface_name, result_url, error_message, raw_json,
      download_latency_ms, upload_latency_ms, bufferbloat_grade
    ) VALUES (
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?
    )
  `);
  const info = stmt.run(
    entry.created_at ?? new Date().toISOString(),
    entry.engine,
    entry.status,
    entry.trigger_type ?? 'manual',
    entry.download_mbps ?? null,
    entry.upload_mbps ?? null,
    entry.ping_ms ?? null,
    entry.jitter_ms ?? null,
    entry.packet_loss ?? null,
    entry.download_bytes ?? null,
    entry.upload_bytes ?? null,
    entry.duration_ms ?? null,
    entry.server_id ?? null,
    entry.server_name ?? null,
    entry.server_location ?? null,
    entry.server_country ?? null,
    entry.isp ?? null,
    entry.external_ip ?? null,
    entry.interface_name ?? null,
    entry.result_url ?? null,
    entry.error_message ?? null,
    entry.raw_json ?? null,
    entry.download_latency_ms ?? null,
    entry.upload_latency_ms ?? null,
    entry.bufferbloat_grade ?? null
  );
  return db.prepare('SELECT * FROM speedtests WHERE id = ?').get(info.lastInsertRowid);
}

export function listSpeedtests({ limit = 100, offset = 0, engine, status, sinceIso } = {}) {
  const clauses = [];
  const params = [];
  if (engine && engine !== 'all') {
    clauses.push('engine = ?');
    params.push(engine);
  }
  if (status && status !== 'all') {
    clauses.push('status = ?');
    params.push(status);
  }
  if (sinceIso) {
    clauses.push('created_at >= ?');
    params.push(sinceIso);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const items = db
    .prepare(`SELECT id, created_at, engine, status, trigger_type, download_mbps, upload_mbps, ping_ms, jitter_ms, packet_loss, download_bytes, upload_bytes, duration_ms, server_id, server_name, server_location, server_country, isp, external_ip, interface_name, result_url, error_message, download_latency_ms, upload_latency_ms, bufferbloat_grade FROM speedtests ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  const total = db.prepare(`SELECT COUNT(*) as c FROM speedtests ${where}`).get(...params).c;
  return { items, total };
}

export function getSpeedtestById(id) {
  return db.prepare('SELECT * FROM speedtests WHERE id = ?').get(id);
}

export function deleteSpeedtest(id) {
  return db.prepare('DELETE FROM speedtests WHERE id = ?').run(id).changes > 0;
}

export function getSpeedtestStats(sinceIso, engine) {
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
  const where = `WHERE ${clauses.join(' AND ')}`;
  const agg = db.prepare(`
    SELECT
      COUNT(*) as count,
      AVG(download_mbps) as avg_download,
      MIN(download_mbps) as min_download,
      MAX(download_mbps) as max_download,
      AVG(upload_mbps) as avg_upload,
      MIN(upload_mbps) as min_upload,
      MAX(upload_mbps) as max_upload,
      AVG(ping_ms) as avg_ping,
      MIN(ping_ms) as min_ping,
      MAX(ping_ms) as max_ping,
      AVG(jitter_ms) as avg_jitter,
      AVG(packet_loss) as avg_packet_loss
    FROM speedtests ${where}
  `).get(...params);

  const totalAll = db.prepare(`SELECT COUNT(*) as c FROM speedtests ${sinceIso ? 'WHERE created_at >= ?' : ''}`).get(...(sinceIso ? [sinceIso] : [])).c;
  const latest = db.prepare('SELECT * FROM speedtests ORDER BY created_at DESC LIMIT 1').get();
  const previousSuccess = db.prepare("SELECT * FROM speedtests WHERE status = 'success' ORDER BY created_at DESC LIMIT 1 OFFSET 1").get();

  return {
    ...agg,
    total_runs: totalAll,
    success_rate: totalAll > 0 ? Number(((agg.count / totalAll) * 100).toFixed(1)) : 100,
    latest,
    previous_success: previousSuccess,
  };
}

export function pruneOldData(retentionDays) {
  if (!retentionDays || retentionDays <= 0) return;
  const cutoff = new Date(Date.now() - retentionDays * 86400 * 1000).toISOString();
  db.prepare('DELETE FROM speedtests WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM monitor_samples WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM notification_logs WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM traceroute_runs WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM dns_monitor_samples WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM outages WHERE ended_at IS NOT NULL AND ended_at < ?').run(cutoff);
  db.prepare('DELETE FROM ip_history WHERE detected_at < ?').run(cutoff);
  db.prepare('DELETE FROM benchmark_batches WHERE created_at < ?').run(cutoff);
}
