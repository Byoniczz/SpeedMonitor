import nodemailer from 'nodemailer';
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

function getQueryParamCI(searchParams, ...names) {
  for (const [k, v] of searchParams.entries()) {
    if (names.includes(k.toLowerCase())) return v;
  }
  return '';
}

async function sendTelegramMessage(botToken, chatId, text, opts = {}) {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const payload = {
    chat_id: chatId,
    text,
    ...(opts.parseMode ? { parse_mode: opts.parseMode } : {}),
    ...(opts.disableNotification ? { disable_notification: true } : {}),
  };
  await postJson(url, payload);
}

async function sendSmtpFromUrl(rawUrl, title, message) {
  const u = new URL(rawUrl);
  const host = u.hostname;
  if (!host) throw new Error('SMTP host missing in URL');

  const port = Number(u.port) || (u.protocol === 'smtps:' ? 465 : 587);
  const encryption = getQueryParamCI(u.searchParams, 'encryption').toLowerCase();
  const useStartTls = getQueryParamCI(u.searchParams, 'usestarttls', 'starttls').toLowerCase();
  const authMode = getQueryParamCI(u.searchParams, 'auth').toLowerCase();

  const secure = u.protocol === 'smtps:' || encryption === 'implicittls' || port === 465;
  const ignoreTLS = encryption === 'none' || useStartTls === 'no' || useStartTls === 'false';
  const requireTLS = encryption === 'explicittls' || useStartTls === 'yes' || useStartTls === 'true';

  const user = decodeURIComponent(u.username || '');
  const pass = decodeURIComponent(u.password || '');

  const fromAddr = getQueryParamCI(u.searchParams, 'fromaddress', 'from') || user;
  const fromName = getQueryParamCI(u.searchParams, 'fromname') || 'SpeedMonitor';
  const toAddresses = getQueryParamCI(u.searchParams, 'toaddresses', 'to');
  const subjectPrefix = getQueryParamCI(u.searchParams, 'subject');

  if (!fromAddr) throw new Error('SMTP URL missing fromaddress= parameter');
  if (!toAddresses) throw new Error('SMTP URL missing toaddresses= parameter');

  const transportOpts = {
    host,
    port,
    secure,
    ignoreTLS,
    requireTLS,
    connectionTimeout: 12_000,
    greetingTimeout: 10_000,
  };

  if (user && authMode !== 'none') {
    transportOpts.auth = { user, pass };
  }

  const transporter = nodemailer.createTransport(transportOpts);
  await transporter.sendMail({
    from: fromName ? `"${fromName}" <${fromAddr}>` : fromAddr,
    to: toAddresses,
    subject: subjectPrefix ? `${subjectPrefix}: ${title}` : `[SpeedMonitor] ${title}`,
    text: `${title}\n\n${message}`,
  });
}

export function buildTaskFromServiceUrl(rawLine, event, title, message, metadata) {
  const raw = String(rawLine || '').trim();
  if (!raw || raw.startsWith('#')) return null;

  let u;
  try {
    u = new URL(raw);
  } catch {
    return {
      channel: 'url',
      run: async () => {
        throw new Error(`Invalid notification URL: ${raw.slice(0, 40)}`);
      },
    };
  }

  const proto = u.protocol.replace(/:$/, '').toLowerCase();

  // telegram://BOT_TOKEN@telegram?chats=123,-456  (or ?channels=...)
  if (proto === 'telegram') {
    const userPart = decodeURIComponent(u.username || '');
    const passPart = decodeURIComponent(u.password || '');
    const botToken = passPart ? `${userPart}:${passPart}` : userPart;
    const rawChats =
      getQueryParamCI(u.searchParams, 'chats', 'channels') ||
      (u.hostname && u.hostname !== 'telegram' ? u.hostname : '') ||
      u.pathname.replace(/^\/+/, '');
    const chats = rawChats
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parseModeRaw = getQueryParamCI(u.searchParams, 'parsemode').toLowerCase();
    const parseMode = parseModeRaw === 'html' ? 'HTML' : parseModeRaw === 'markdown' ? 'Markdown' : undefined;
    const disableNotification = getQueryParamCI(u.searchParams, 'notification').toLowerCase() === 'no';

    return {
      channel: 'telegram-url',
      run: async () => {
        if (!botToken) throw new Error('Telegram bot token missing in telegram:// URL');
        if (chats.length === 0) throw new Error('Telegram chats/channels missing in telegram:// URL');
        for (const chatId of chats) {
          await sendTelegramMessage(botToken, chatId, `${title}\n\n${message}`, {
            parseMode,
            disableNotification,
          });
        }
      },
    };
  }

  // smtp://user:pass@host:port/?fromaddress=...&toaddresses=...
  if (proto === 'smtp' || proto === 'smtps') {
    return {
      channel: 'smtp',
      run: () => sendSmtpFromUrl(raw, title, message),
    };
  }

  // discord://token@webhook_id
  if (proto === 'discord') {
    const color = event.includes('fail') || event.includes('down') ? 0xef4444 : event.includes('threshold') ? 0xf59e0b : 0x06b6d4;
    const webhookUrl = `https://discord.com/api/webhooks/${u.hostname}/${decodeURIComponent(u.username)}`;
    return {
      channel: 'discord-url',
      run: () =>
        postJson(webhookUrl, {
          username: 'SpeedMonitor',
          embeds: [{ title, description: message, color, timestamp: new Date().toISOString() }],
        }),
    };
  }

  // slack://tokenA/tokenB/tokenC
  if (proto === 'slack') {
    const parts = [u.hostname, ...u.pathname.split('/').filter(Boolean)].filter(Boolean);
    const webhookUrl = `https://hooks.slack.com/services/${parts.join('/')}`;
    return {
      channel: 'slack-url',
      run: () => postJson(webhookUrl, { text: `*${title}*\n${message}` }),
    };
  }

  // ntfy://[user:pass@]host[:port]/topic or ntfy+http://...
  if (proto === 'ntfy' || proto === 'ntfy+http') {
    const scheme = proto === 'ntfy+http' ? 'http' : 'https';
    const topic = u.pathname.replace(/^\/+/, '');
    const headers = { Title: title };
    if (u.username || u.password) {
      const creds = Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64');
      headers.Authorization = `Basic ${creds}`;
    }
    return {
      channel: 'ntfy-url',
      run: async () => {
        if (!topic) throw new Error('ntfy topic missing in URL');
        const res = await fetch(`${scheme}://${u.host}/${topic}`, {
          method: 'POST',
          headers,
          body: message,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      },
    };
  }

  // gotify://host[:port]/token or gotify+http://...
  if (proto === 'gotify' || proto === 'gotify+http') {
    const scheme = proto === 'gotify+http' ? 'http' : 'https';
    const token = u.pathname.replace(/^\/+/, '');
    return {
      channel: 'gotify-url',
      run: () =>
        postJson(`${scheme}://${u.host}/message?token=${encodeURIComponent(token)}`, {
          title,
          message,
          priority: event.includes('fail') || event.includes('down') ? 8 : 5,
        }),
    };
  }

  // generic+https://... or generic+http://... or https://...
  if (proto === 'generic+https' || proto === 'generic+http' || proto === 'https' || proto === 'http') {
    const target = raw.replace(/^generic\+/i, '');
    return {
      channel: 'webhook-url',
      run: () =>
        postJson(target, {
          source: 'speedmonitor',
          event,
          title,
          message,
          metadata,
          timestamp: new Date().toISOString(),
        }),
    };
  }

  return {
    channel: proto || 'url',
    run: async () => {
      throw new Error(`Unsupported notification URL scheme: ${proto}://`);
    },
  };
}

export async function dispatchNotification(event, title, message, metadata = {}) {
  const { notifications } = getAllSettings();
  const tasks = [];

  // 1. Unified Shoutrrr / Service URLs (multi-line) + dedicated smtpUrl
  const urlLines = [
    ...(notifications.serviceUrls ? String(notifications.serviceUrls).split(/\r?\n/) : []),
    ...(notifications.smtpUrl ? [String(notifications.smtpUrl)] : []),
  ];
  for (const line of urlLines) {
    const task = buildTaskFromServiceUrl(line, event, title, message, metadata);
    if (task) tasks.push(task);
  }

  // 2. Individual channel fields (also accept telegram:// pasted directly into telegramBotToken)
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

  if (notifications.telegramBotToken) {
    if (/^telegram:\/\//i.test(notifications.telegramBotToken.trim())) {
      const task = buildTaskFromServiceUrl(notifications.telegramBotToken, event, title, message, metadata);
      if (task) tasks.push(task);
    } else if (notifications.telegramChatId) {
      tasks.push({
        channel: 'telegram',
        run: () =>
          sendTelegramMessage(notifications.telegramBotToken, notifications.telegramChatId, `${title}\n\n${message}`),
      });
    }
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
