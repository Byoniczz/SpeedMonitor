import { Cron } from 'croner';
import { getAllSettings, insertSpeedtest, pruneOldData } from '../db.js';
import { runSpeedtestEngine } from '../engines/index.js';
import { broadcastEvent } from './sse.js';
import { dispatchNotification, evaluateThresholds } from './notifier.js';
import { createScheduleRunner } from './scheduleHelper.js';
import { trackPublicIp } from './outageTracker.js';

let runner = null;
let pruneJob = null;
let currentRun = null;

export function getRunState() {
  return currentRun;
}

export function getNextRunIso() {
  return runner ? runner.getNextRunIso() : null;
}

export async function executeSpeedtest({ trigger = 'manual', engine, serverId } = {}) {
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
    let guardTimer;
    const resultData = await Promise.race([
      runSpeedtestEngine(settings, { engine: activeEngine, serverId }, (progressPayload) => {
        if (!currentRun) return;
        currentRun = {
          ...currentRun,
          ...progressPayload,
        };
        broadcastEvent('speedtest:progress', currentRun);
      }),
      new Promise((_, reject) => {
        guardTimer = setTimeout(() => reject(new Error('Speedtest timed out after 150s')), 150_000);
      }),
    ]).finally(() => clearTimeout(guardTimer));

    const saved = insertSpeedtest({
      ...resultData,
      trigger_type: trigger,
    });

    if (saved.external_ip) {
      trackPublicIp(saved.external_ip, saved.isp);
    }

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
  if (runner) {
    runner.stop();
    runner = null;
  }

  const settings = getAllSettings();
  if (settings.scheduleEnabled) {
    const cfg = settings.scheduleConfig || { mode: 'cron', cronExpr: settings.scheduleCron || '0 * * * *' };
    runner = createScheduleRunner(
      cfg,
      () => {
        if (!currentRun) {
          executeSpeedtest({ trigger: 'scheduled' }).catch(() => {});
        }
      },
      settings.scheduleCron || '0 * * * *'
    );
  }

  if (!pruneJob) {
    pruneJob = new Cron('15 3 * * *', () => {
      const s = getAllSettings();
      pruneOldData(s.retentionDays);
    });
  }
}
