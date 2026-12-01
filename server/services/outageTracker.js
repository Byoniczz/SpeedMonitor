import { db, getAllSettings } from '../db.js';
import { dispatchNotification } from './notifier.js';
import { broadcastEvent } from './sse.js';

export function evaluateLineOutage() {
  const enabledMonitors = db.prepare('SELECT id FROM monitors WHERE enabled = 1').all();
  if (enabledMonitors.length === 0) return null;

  let downCount = 0;
  let checkedCount = 0;
  for (const m of enabledMonitors) {
    const latest = db
      .prepare('SELECT status FROM monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(m.id);
    if (!latest) continue;
    checkedCount++;
    if (latest.status === 'down') downCount++;
  }

  if (checkedCount === 0) return null;
  const allDown = checkedCount === enabledMonitors.length && downCount === enabledMonitors.length;
  const openOutage = db.prepare('SELECT * FROM outages WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1').get();
  const { notifications } = getAllSettings();
  const now = new Date().toISOString();

  if (allDown && !openOutage) {
    const info = db
      .prepare('INSERT INTO outages (started_at, ended_at, duration_sec, reason) VALUES (?, NULL, NULL, ?)')
      .run(now, `All ${enabledMonitors.length} Ping monitors unreachable`);
    const created = db.prepare('SELECT * FROM outages WHERE id = ?').get(info.lastInsertRowid);
    broadcastEvent('outage:update', { activeOutage: created });

    if (notifications?.notifyOnOutage) {
      dispatchNotification(
        'line_outage',
        'WAN Outage Detected',
        `All ${enabledMonitors.length} monitored hosts are unreachable since ${new Date(now).toLocaleTimeString()}.`
      ).catch(() => {});
    }
    return created;
  }

  if (!allDown && openOutage) {
    const durationSec = Math.max(1, Math.round((Date.now() - new Date(openOutage.started_at).getTime()) / 1000));
    db.prepare('UPDATE outages SET ended_at = ?, duration_sec = ? WHERE id = ?').run(now, durationSec, openOutage.id);
    const closed = db.prepare('SELECT * FROM outages WHERE id = ?').get(openOutage.id);
    broadcastEvent('outage:update', { activeOutage: null, lastClosed: closed });

    if (notifications?.notifyOnOutage) {
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      dispatchNotification(
        'line_recovered',
        'WAN Line Recovered',
        `Internet connectivity restored after ${mins > 0 ? `${mins}m ${secs}s` : `${secs}s`}.`
      ).catch(() => {});
    }
    return closed;
  }

  return openOutage || null;
}

export function trackPublicIp(ip, isp = null) {
  const cleanIp = String(ip || '').trim();
  if (!cleanIp) return { changed: false, ip: null };

  const latest = db.prepare('SELECT * FROM ip_history ORDER BY id DESC LIMIT 1').get();
  if (latest && latest.ip === cleanIp) {
    return { changed: false, ip: cleanIp };
  }

  const now = new Date().toISOString();
  db.prepare('INSERT INTO ip_history (ip, isp, detected_at) VALUES (?, ?, ?)').run(cleanIp, isp || null, now);

  if (latest && latest.ip !== cleanIp) {
    const { notifications } = getAllSettings();
    broadcastEvent('ip:changed', { previousIp: latest.ip, newIp: cleanIp, isp, detectedAt: now });
    if (notifications?.notifyOnIpChange) {
      dispatchNotification(
        'ip_changed',
        'Public WAN IP Changed',
        `Previous IP: ${latest.ip}\nNew IP: ${cleanIp}${isp ? `\nISP: ${isp}` : ''}`
      ).catch(() => {});
    }
    return { changed: true, previousIp: latest.ip, ip: cleanIp };
  }

  return { changed: false, ip: cleanIp };
}

export function listOutagesAndIp(limit = 20) {
  const outages = db.prepare('SELECT * FROM outages ORDER BY id DESC LIMIT ?').all(limit);
  const activeOutage = db.prepare('SELECT * FROM outages WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1').get() || null;
  const ipHistory = db.prepare('SELECT * FROM ip_history ORDER BY id DESC LIMIT ?').all(limit);
  return {
    activeOutage,
    outages,
    ipHistory,
    currentIp: ipHistory[0] || null,
  };
}
