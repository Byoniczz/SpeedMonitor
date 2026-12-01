import crypto from 'node:crypto';
import { db, getAllSettings } from '../db.js';
import { runSpeedtestEngine } from '../engines/index.js';
import { broadcastEvent } from './sse.js';
import { getRunState } from './scheduler.js';

let activeBenchmark = null;

export function getBenchmarkState() {
  return activeBenchmark;
}

export function listBenchmarkBatches(limit = 10) {
  const batches = db.prepare('SELECT * FROM benchmark_batches ORDER BY created_at DESC LIMIT ?').all(limit);
  return batches.map((b) => ({
    ...b,
    results: db.prepare('SELECT * FROM benchmark_results WHERE batch_id = ? ORDER BY id ASC').all(b.id),
  }));
}

export function deleteBenchmarkBatch(batchId) {
  return db.prepare('DELETE FROM benchmark_batches WHERE id = ?').run(batchId).changes > 0;
}

export async function runMultiServerBenchmark(targets) {
  if (activeBenchmark) {
    const err = new Error('A multi-server benchmark is already running');
    err.statusCode = 409;
    throw err;
  }
  if (getRunState()) {
    const err = new Error('A speedtest is currently running');
    err.statusCode = 409;
    throw err;
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    const err = new Error('Select at least one target server');
    err.statusCode = 400;
    throw err;
  }

  const cleanTargets = targets.slice(0, 8).map((t) => ({
    engine: t.engine || 'ookla',
    serverId: t.serverId ? String(t.serverId).trim() : '',
    serverName: t.serverName ? String(t.serverName) : '',
    serverLocation: t.serverLocation ? String(t.serverLocation) : '',
  }));

  const batchId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO benchmark_batches (id, created_at, total_targets, completed_targets, status) VALUES (?, ?, ?, 0, ?)'
  ).run(batchId, startedAt, cleanTargets.length, 'running');

  activeBenchmark = {
    batchId,
    startedAt,
    total: cleanTargets.length,
    completed: 0,
    currentIndex: 0,
    currentTarget: cleanTargets[0],
    phase: 'initializing',
  };
  broadcastEvent('benchmark:start', activeBenchmark);

  const settings = getAllSettings();

  for (let i = 0; i < cleanTargets.length; i++) {
    const target = cleanTargets[i];
    activeBenchmark = {
      ...activeBenchmark,
      currentIndex: i,
      currentTarget: target,
      phase: 'connecting',
    };
    broadcastEvent('benchmark:progress', activeBenchmark);

    try {
      const res = await runSpeedtestEngine(
        settings,
        { engine: target.engine, serverId: target.serverId || undefined },
        (prog) => {
          if (!activeBenchmark) return;
          activeBenchmark = {
            ...activeBenchmark,
            phase: prog.phase || 'running',
            downloadMbps: prog.downloadMbps,
            uploadMbps: prog.uploadMbps,
            pingMs: prog.pingMs,
          };
          broadcastEvent('benchmark:progress', activeBenchmark);
        }
      );

      db.prepare(
        `INSERT INTO benchmark_results (
          batch_id, created_at, engine, server_id, server_name, server_location, status,
          download_mbps, upload_mbps, ping_ms, jitter_ms, packet_loss,
          download_latency_ms, upload_latency_ms, bufferbloat_grade, duration_ms, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, 'success', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(
        batchId,
        new Date().toISOString(),
        res.engine,
        res.server_id || target.serverId || null,
        res.server_name || target.serverName || null,
        res.server_location || target.serverLocation || null,
        res.download_mbps ?? null,
        res.upload_mbps ?? null,
        res.ping_ms ?? null,
        res.jitter_ms ?? null,
        res.packet_loss ?? null,
        res.download_latency_ms ?? null,
        res.upload_latency_ms ?? null,
        res.bufferbloat_grade ?? null,
        res.duration_ms ?? null
      );
    } catch (err) {
      db.prepare(
        `INSERT INTO benchmark_results (
          batch_id, created_at, engine, server_id, server_name, server_location, status, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, 'failed', ?)`
      ).run(
        batchId,
        new Date().toISOString(),
        target.engine,
        target.serverId || null,
        target.serverName || null,
        target.serverLocation || null,
        err.message
      );
    }

    db.prepare('UPDATE benchmark_batches SET completed_targets = ? WHERE id = ?').run(i + 1, batchId);
    activeBenchmark = {
      ...activeBenchmark,
      completed: i + 1,
    };
    broadcastEvent('benchmark:progress', activeBenchmark);
  }

  db.prepare('UPDATE benchmark_batches SET status = ? WHERE id = ?').run('completed', batchId);
  const finishedBatch = listBenchmarkBatches(1).find((b) => b.id === batchId) || null;
  activeBenchmark = null;
  broadcastEvent('benchmark:complete', { batch: finishedBatch });
  return finishedBatch;
}
