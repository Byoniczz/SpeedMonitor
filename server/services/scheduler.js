import { Cron } from 'croner';
import { getAllSettings, insertSpeedtest, pruneOldData } from '../db.js';
import { runSpeedtestEngine } from '../engines/index.js';
import { broadcastEvent } from './sse.js';
import { dispatchNotification, evaluateThresholds } from './notifier.js';

let cronJob = null;
let pruneJob = null;
let currentRun = null;

export function getRunState() {
  return currentRun;
}

export function getNextRunIso() {
  if (!cronJob) return null;
  const next = cronJob.nextRun();
  return next ? next.toISOString() : null;
}

export async function executeSpeedtest({ trigger = 'manual', engine } = {}) {
  if (currentRun) {
    const err = new Error('A speedtest is already in progress');
    err.statusCode = 409;
    throw err;
  }

  const settings = getAllSettings();
  const activeEngine = engine || settings.engine || 'ookla';
  currentRun = {
    startedAt: new Date().toISOString(),
    trigger,
    engine: activeEngine,
    phase: 'initializing',
    progress: 0.02,
    downloadMbps: null,
    uploadMbps: null,
    pingMs: null,
    jitterMs: null,
    serverName: null,
  };

  broadcastEvent('speedtest:start', currentRun);

  try {
    const resultData = await runSpeedtestEngine(settings, activeEngine, (progressPayload) => {
      currentRun = {
        ...currentRun,
        ...progressPayload,
      };
      broadcastEvent('speedtest:progress', currentRun);
    });

    const saved = insertSpeedtest({
      ...resultData,
      trigger_type: trigger,
    });

    const breaches = evaluateThresholds(saved, settings.thresholds);
    const { notifications } = settings;

    if (breaches.length > 0 && notifications.notifyOnThreshold) {
      dispatchNotification(
        'speedtest_threshold',
        `Speedtest Threshold Alert (${saved.engine})`,
        `${breaches.join(' | ')}\nServer: ${saved.server_name || 'N/A'} (${saved.server_location || ''})`,
        saved
      ).catch(() => {});
    } else if (notifications.notifyOnSuccess) {
      dispatchNotification(
        'speedtest_success',
        `Speedtest Completed (${saved.engine})`,
        `Download: ${saved.download_mbps} Mbps | Upload: ${saved.upload_mbps} Mbps | Ping: ${saved.ping_ms} ms`,
        saved
      ).catch(() => {});
    }

    currentRun = null;
    broadcastEvent('speedtest:complete', { result: saved, breaches });
    return { result: saved, breaches };
  } catch (err) {
    const failed = insertSpeedtest({
      engine: activeEngine,
      status: 'failed',
      trigger_type: trigger,
      error_message: err.message,
    });

    if (settings.notifications?.notifyOnFailure) {
      dispatchNotification(
        'speedtest_failed',
        `Speedtest Failed (${activeEngine})`,
        err.message,
        failed
      ).catch(() => {});
    }

    currentRun = null;
    broadcastEvent('speedtest:complete', { result: failed, breaches: [], error: err.message });
    return { result: failed, breaches: [], error: err.message };
  }
}

export function reloadScheduler() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }

  const settings = getAllSettings();
  if (settings.scheduleEnabled && settings.scheduleCron) {
    try {
      cronJob = new Cron(settings.scheduleCron, () => {
        if (!currentRun) {
          executeSpeedtest({ trigger: 'scheduled' }).catch(() => {});
        }
      });
    } catch (err) {
      console.error('[Scheduler] Invalid cron expression:', settings.scheduleCron, err.message);
    }
  }

  if (!pruneJob) {
    pruneJob = new Cron('15 3 * * *', () => {
      const s = getAllSettings();
      pruneOldData(s.retentionDays);
    });
  }
}
