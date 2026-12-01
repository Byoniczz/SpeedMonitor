import { db, DEFAULT_SCHEDULE_CONFIG } from '../db.js';
import { runTracerouteDiagnostic } from './diagnostics.js';
import { createScheduleRunner, normalizeScheduleConfig } from './scheduleHelper.js';
import { broadcastEvent } from './sse.js';

const jobRunners = new Map();
const runningJobs = new Set();

export async function executeTracerouteJob(job, triggerType = 'scheduled') {
  if (runningJobs.has(job.id)) return null;
  runningJobs.add(job.id);
  const now = new Date().toISOString();

  try {
    const res = await runTracerouteDiagnostic({ host: job.host, maxHops: job.max_hops });
    const info = db
      .prepare(
        `INSERT INTO traceroute_runs (job_id, host, trigger_type, created_at, duration_ms, hop_count, reached, hops_json, raw_output, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        job.id,
        job.host,
        triggerType,
        now,
        res.durationMs,
        res.hopCount,
        res.reached ? 1 : 0,
        JSON.stringify(res.hops || []),
        res.output
      );
    const saved = db.prepare('SELECT * FROM traceroute_runs WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('traceroute:complete', { jobId: job.id, run: saved });
    return saved;
  } catch (err) {
    const info = db
      .prepare(
        `INSERT INTO traceroute_runs (job_id, host, trigger_type, created_at, duration_ms, hop_count, reached, hops_json, raw_output, error_message)
         VALUES (?, ?, ?, ?, NULL, 0, 0, '[]', NULL, ?)`
      )
      .run(job.id, job.host, triggerType, now, err.message);
    const saved = db.prepare('SELECT * FROM traceroute_runs WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('traceroute:complete', { jobId: job.id, run: saved });
    return saved;
  } finally {
    runningJobs.delete(job.id);
  }
}

export function reloadTracerouteSchedules() {
  for (const r of jobRunners.values()) {
    r.stop();
  }
  jobRunners.clear();

  const jobs = db.prepare('SELECT * FROM traceroute_jobs WHERE enabled = 1').all();
  for (const job of jobs) {
    let parsedSchedule = DEFAULT_SCHEDULE_CONFIG;
    try {
      parsedSchedule = normalizeScheduleConfig(JSON.parse(job.schedule_json));
    } catch {
      // fallback default
    }
    const runner = createScheduleRunner(parsedSchedule, () => {
      executeTracerouteJob(job, 'scheduled').catch(() => {});
    });
    jobRunners.set(job.id, runner);
  }
}

export function startTracerouteScheduler() {
  reloadTracerouteSchedules();
}

export function listTracerouteJobsWithRuns() {
  const jobs = db.prepare('SELECT * FROM traceroute_jobs ORDER BY id ASC').all();
  return jobs.map((job) => {
    let scheduleConfig = DEFAULT_SCHEDULE_CONFIG;
    try {
      scheduleConfig = normalizeScheduleConfig(JSON.parse(job.schedule_json));
    } catch {
      // ignore
    }
    const latest = db
      .prepare('SELECT * FROM traceroute_runs WHERE job_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(job.id);
    const recentRuns = db
      .prepare(
        'SELECT id, job_id, host, trigger_type, created_at, duration_ms, hop_count, reached, error_message FROM traceroute_runs WHERE job_id = ? ORDER BY created_at DESC LIMIT 15'
      )
      .all(job.id);
    const activeRunner = jobRunners.get(job.id);

    return {
      ...job,
      enabled: Boolean(job.enabled),
      scheduleConfig,
      nextRun: activeRunner ? activeRunner.getNextRunIso() : null,
      running: runningJobs.has(job.id),
      latest: latest || null,
      recentRuns,
    };
  });
}
