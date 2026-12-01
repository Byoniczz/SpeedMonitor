import { db, getAllSettings } from '../db.js';
import { broadcastEvent } from './sse.js';

function logNotification(channel, event, message, status, errorMessage = null) {
  try {
    db.prepare(
      'INSERT INTO notification_logs (created_at, channel, event, message, status, error_message) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(new Date().toISOString(), channel, event, message, status, errorMessage);
  } catch {
    // ignore log failure
  }
}

export function listNotificationLogs(limit = 30) {
  return db.prepare('SELECT * FROM notification_logs ORDER BY created_at DESC LIMIT ?').all(limit);
}

export function evaluateThresholds(result, thresholds) {
  if (!thresholds?.enabled || result.status !== 'success') return [];
  const breaches = [];
  if (typeof thresholds.minDownloadMbps === 'number' && thresholds.minDownloadMbps > 0 && result.download_mbps != null) {
    if (result.download_mbps < thresholds.minDownloadMbps) {
      breaches.push(`Download ${result.download_mbps} Mbps < ${thresholds.minDownloadMbps} Mbps`);
    }
  }
  if (typeof thresholds.minUploadMbps === 'number' && thresholds.minUploadMbps > 0 && result.upload_mbps != null) {
    if (result.upload_mbps < thresholds.minUploadMbps) {
      breaches.push(`Upload ${result.upload_mbps} Mbps < ${thresholds.minUploadMbps} Mbps`);
    }
  }
  if (typeof thresholds.maxPingMs === 'number' && thresholds.maxPingMs > 0 && result.ping_ms != null) {
    if (result.ping_ms > thresholds.maxPingMs) {
      breaches.push(`Ping ${result.ping_ms} ms > ${thresholds.maxPingMs} ms`);
    }
  }
  if (typeof thresholds.maxPacketLoss === 'number' && thresholds.maxPacketLoss >= 0 && result.packet_loss != null) {
    if (result.packet_loss > thresholds.maxPacketLoss) {
      breaches.push(`Packet Loss ${result.packet_loss}% > ${thresholds.maxPacketLoss}%`);
    }
  }
  return breaches;
}

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
}

export async function dispatchNotification(event, title, message, metadata = {}) {
  const { notifications } = getAllSettings();
  const tasks = [];

  if (notifications.discordWebhook) {
    const color = event.includes('fail') || event.includes('down') ? 0xef4444 : event.includes('threshold') ? 0xf59e0b : 0x06b6d4;
    tasks.push({
      channel: 'discord',
      run: () =>
        postJson(notifications.discordWebhook, {
          username: 'SpeedMonitor',
          embeds: [
            {
              title,
              description: message,
              color,
              timestamp: new Date().toISOString(),
            },
          ],
        }),
    });
  }

  if (notifications.slackWebhook) {
    tasks.push({
      channel: 'slack',
      run: () =>
        postJson(notifications.slackWebhook, {
          text: `*${title}*\n${message}`,
        }),
    });
  }

  if (notifications.telegramBotToken && notifications.telegramChatId) {
    const url = `https://api.telegram.org/bot${notifications.telegramBotToken}/sendMessage`;
    tasks.push({
      channel: 'telegram',
      run: () =>
        postJson(url, {
          chat_id: notifications.telegramChatId,
          text: `${title}\n\n${message}`,
        }),
    });
  }

  if (notifications.ntfyUrl && notifications.ntfyTopic) {
    const base = notifications.ntfyUrl.replace(/\/+$/, '');
    tasks.push({
      channel: 'ntfy',
      run: async () => {
        const res = await fetch(`${base}/${encodeURIComponent(notifications.ntfyTopic)}`, {
          method: 'POST',
          headers: { Title: title },
          body: message,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      },
    });
  }

  if (notifications.gotifyUrl && notifications.gotifyToken) {
    const base = notifications.gotifyUrl.replace(/\/+$/, '');
    tasks.push({
      channel: 'gotify',
      run: () =>
        postJson(`${base}/message?token=${encodeURIComponent(notifications.gotifyToken)}`, {
          title,
          message,
          priority: event.includes('fail') || event.includes('down') ? 8 : 5,
        }),
    });
  }

  if (notifications.customWebhook) {
    tasks.push({
      channel: 'webhook',
      run: () =>
        postJson(notifications.customWebhook, {
          source: 'speedmonitor',
          event,
          title,
          message,
          metadata,
          timestamp: new Date().toISOString(),
        }),
    });
  }

  const results = [];
  for (const t of tasks) {
    try {
      await t.run();
      logNotification(t.channel, event, `${title}: ${message}`, 'sent');
      results.push({ channel: t.channel, ok: true });
    } catch (err) {
      logNotification(t.channel, event, `${title}: ${message}`, 'failed', err.message);
      results.push({ channel: t.channel, ok: false, error: err.message });
    }
  }

  if (results.length > 0) {
    broadcastEvent('notification:sent', { event, title, results });
  }
  return results;
}
