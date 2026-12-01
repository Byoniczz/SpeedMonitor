import { Cron } from 'croner';
import { db, getAllSettings } from '../db.js';
import { dispatchNotification } from './notifier.js';
import { listMonitorsWithStats } from './monitors.js';
import { listDnsMonitorsWithStats } from './dnsMonitors.js';

let briefingJob = null;

export function buildBriefingSummary(hours = 24) {
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const settings = getAllSettings();
  const agg = db
    .prepare(
      `SELECT
         COUNT(*) as count,
         AVG(download_mbps) as avg_dl,
         MIN(download_mbps) as min_dl,
         MAX(download_mbps) as max_dl,
         AVG(upload_mbps) as avg_ul,
         MIN(upload_mbps) as min_ul,
         MAX(upload_mbps) as max_ul,
         AVG(ping_ms) as avg_ping,
         AVG(jitter_ms) as avg_jitter
       FROM speedtests
       WHERE status = 'success' AND created_at >= ?`
    )
    .get(since);

  const failedCount = db
    .prepare("SELECT COUNT(*) as c FROM speedtests WHERE status = 'failed' AND created_at >= ?")
    .get(since).c;

  const pingMonitors = listMonitorsWithStats(hours);
  const dnsMonitors = listDnsMonitorsWithStats(hours);
  const outagesCount = db.prepare('SELECT COUNT(*) as c FROM outages WHERE started_at >= ?').get(since).c;
  const latestIp = db.prepare('SELECT ip FROM ip_history ORDER BY id DESC LIMIT 1').get()?.ip || 'N/A';

  const periodLabel = hours >= 168 ? '7 giorni' : '24 ore';
  const lines = [`Riepilogo Rete (${periodLabel}):`];

  if (agg.count > 0) {
    lines.push(
      `Download: avg ${agg.avg_dl.toFixed(1)} Mbps (min ${agg.min_dl.toFixed(1)} / max ${agg.max_dl.toFixed(1)})`
    );
    lines.push(
      `Upload: avg ${agg.avg_ul.toFixed(1)} Mbps (min ${agg.min_ul.toFixed(1)} / max ${agg.max_ul.toFixed(1)})`
    );
    lines.push(`Ping: ${agg.avg_ping.toFixed(1)} ms | Jitter: ${agg.avg_jitter != null ? agg.avg_jitter.toFixed(1) : '—'} ms`);
    if (settings.sla?.enabled && settings.sla.contractDownloadMbps > 0) {
      const slaPct = ((agg.avg_dl / settings.sla.contractDownloadMbps) * 100).toFixed(1);
      lines.push(`SLA Contratto (${settings.sla.contractDownloadMbps} Mbps): ${slaPct}%`);
    }
  } else {
    lines.push('Nessuno speedtest completato nel periodo.');
  }

  if (failedCount > 0) lines.push(`Test falliti: ${failedCount}`);

  if (pingMonitors.length > 0) {
    const avgPingUp = pingMonitors
      .map((m) => m.uptime_pct)
      .filter((v) => v != null);
    if (avgPingUp.length) {
      const u = (avgPingUp.reduce((a, b) => a + b, 0) / avgPingUp.length).toFixed(2);
      lines.push(`Uptime Monitor Ping: ${u}% (${pingMonitors.length} target)`);
    }
  }

  if (dnsMonitors.length > 0) {
    const avgDnsUp = dnsMonitors
      .map((m) => m.uptime_pct)
      .filter((v) => v != null);
    if (avgDnsUp.length) {
      const u = (avgDnsUp.reduce((a, b) => a + b, 0) / avgDnsUp.length).toFixed(2);
      lines.push(`Uptime Monitor DNS: ${u}% (${dnsMonitors.length} resolver)`);
    }
  }

  lines.push(`Outage linea: ${outagesCount} | IP WAN: ${latestIp}`);
  return {
    title: `SpeedMonitor Network Briefing (${periodLabel})`,
    message: lines.join('\n'),
  };
}

export async function sendBriefingNow() {
  const settings = getAllSettings();
  const hours = settings.briefing?.frequency === 'weekly' ? 168 : 24;
  const { title, message } = buildBriefingSummary(hours);
  return await dispatchNotification('network_briefing', title, message);
}

export function reloadBriefingScheduler() {
  if (briefingJob) {
    briefingJob.stop();
    briefingJob = null;
  }
  const { briefing } = getAllSettings();
  if (!briefing?.enabled) return;

  const [hh, mm] = String(briefing.time || '08:00').split(':').map(Number);
  const safeH = Number.isInteger(hh) && hh >= 0 && hh <= 23 ? hh : 8;
  const safeM = Number.isInteger(mm) && mm >= 0 && mm <= 59 ? mm : 0;
  const expr = briefing.frequency === 'weekly' ? `${safeM} ${safeH} * * 1` : `${safeM} ${safeH} * * *`;

  briefingJob = new Cron(expr, () => {
    sendBriefingNow().catch(() => {});
  });
}
