import nodemailer from 'nodemailer';
import { db, getAllSettings } from '../db.js';
import { broadcastEvent } from './sse.js';

export function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function eventToRuleKey(event) {
  if (event === 'speedtest_threshold') return 'threshold';
  if (event === 'speedtest_failed') return 'failure';
  if (event === 'speedtest_success') return 'success';
  if (
    event === 'monitor_down' ||
    event === 'monitor_recovered' ||
    event === 'dns_monitor_down' ||
    event === 'dns_monitor_recovered'
  ) {
    return 'monitorDown';
  }
  if (event === 'line_outage' || event === 'line_recovered') return 'outage';
  if (event === 'ip_changed') return 'ipChange';
  if (event === 'network_briefing') return 'briefing';
  return null; // 'test' or unknown always allowed
}

export function isEventEnabledForChannel(notifications, channelKey, event, alsoAllowEventKey = null) {
  const ruleKey = eventToRuleKey(event);
  if (!ruleKey) return true; // 'test' always fires

  const checkSingle = (rk) => {
    const rule = notifications?.channelRules?.[channelKey];
    if (rule && typeof rule[rk] === 'boolean') {
      return rule[rk];
    }
    const globalDefaults = {
      threshold: Boolean(notifications?.notifyOnThreshold),
      failure: Boolean(notifications?.notifyOnFailure),
      monitorDown: Boolean(notifications?.notifyOnMonitorDown),
      outage: Boolean(notifications?.notifyOnOutage),
      ipChange: Boolean(notifications?.notifyOnIpChange),
      briefing: true,
      success: Boolean(notifications?.notifyOnSuccess),
    };
    return globalDefaults[rk] ?? true;
  };

  if (checkSingle(ruleKey)) return true;
  if (alsoAllowEventKey && checkSingle(alsoAllowEventKey)) return true;
  return false;
}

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

export function buildTaskFromServiceUrl(rawLine, event, title, message, metadata, forcedKey = null) {
  const raw = String(rawLine || '').trim();
  if (!raw || raw.startsWith('#')) return null;
  const key = forcedKey || `url:${fnv1aHex(raw)}`;

  let u;
  try {
    u = new URL(raw);
  } catch {
    return {
      key,
      channel: 'url',
      run: async () => {
        throw new Error(`Invalid notification URL: ${raw.slice(0, 40)}`);
      },
    };
  }

  const proto = u.protocol.replace(/:$/, '').toLowerCase();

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
      key,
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

  if (proto === 'smtp' || proto === 'smtps') {
    return {
      key,
      channel: 'smtp',
      run: () => sendSmtpFromUrl(raw, title, message),
    };
  }

  if (proto === 'discord') {
    const color = event.includes('fail') || event.includes('down') || event.includes('outage') ? 0xef4444 : event.includes('threshold') ? 0xf59e0b : 0x06b6d4;
    const webhookUrl = `https://discord.com/api/webhooks/${u.hostname}/${decodeURIComponent(u.username)}`;
    return {
      key,
      channel: 'discord-url',
      run: () =>
        postJson(webhookUrl, {
          username: 'SpeedMonitor',
          embeds: [{ title, description: message, color, timestamp: new Date().toISOString() }],
        }),
    };
  }

  if (proto === 'slack') {
    const parts = [u.hostname, ...u.pathname.split('/').filter(Boolean)].filter(Boolean);
    const webhookUrl = `https://hooks.slack.com/services/${parts.join('/')}`;
    return {
      key,
      channel: 'slack-url',
      run: () => postJson(webhookUrl, { text: `*${title}*\n${message}` }),
    };
  }

  if (proto === 'ntfy' || proto === 'ntfy+http') {
    const scheme = proto === 'ntfy+http' ? 'http' : 'https';
    const topic = u.pathname.replace(/^\/+/, '');
    const headers = { Title: title };
    if (u.username || u.password) {
      const creds = Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64');
      headers.Authorization = `Basic ${creds}`;
    }
    return {
      key,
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

  if (proto === 'gotify' || proto === 'gotify+http') {
    const scheme = proto === 'gotify+http' ? 'http' : 'https';
    const token = u.pathname.replace(/^\/+/, '');
    return {
      key,
      channel: 'gotify-url',
      run: () =>
        postJson(`${scheme}://${u.host}/message?token=${encodeURIComponent(token)}`, {
          title,
          message,
          priority: event.includes('fail') || event.includes('down') ? 8 : 5,
        }),
    };
  }

  if (proto === 'generic+https' || proto === 'generic+http' || proto === 'https' || proto === 'http') {
    const target = raw.replace(/^generic\+/i, '');
    return {
      key,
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
    key,
    channel: proto || 'url',
    run: async () => {
      throw new Error(`Unsupported notification URL scheme: ${proto}://`);
    },
  };
}

export async function dispatchNotification(event, title, message, metadata = {}, options = {}) {
  const { notifications } = getAllSettings();
  const tasks = [];

  if (notifications.serviceUrls) {
    for (const line of String(notifications.serviceUrls).split(/\r?\n/)) {
      const task = buildTaskFromServiceUrl(line, event, title, message, metadata);
      if (task) tasks.push(task);
    }
  }

  if (notifications.smtpUrl) {
    const task = buildTaskFromServiceUrl(notifications.smtpUrl, event, title, message, metadata, 'smtpUrl');
    if (task) tasks.push(task);
  }

  if (notifications.discordWebhook) {
    const color = event.includes('fail') || event.includes('down') || event.includes('outage') ? 0xef4444 : event.includes('threshold') ? 0xf59e0b : 0x06b6d4;
    tasks.push({
      key: 'discord',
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
      key: 'slack',
      channel: 'slack',
      run: () =>
        postJson(notifications.slackWebhook, {
          text: `*${title}*\n${message}`,
        }),
    });
  }

  if (notifications.telegramBotToken) {
    if (/^telegram:\/\//i.test(notifications.telegramBotToken.trim())) {
      const task = buildTaskFromServiceUrl(notifications.telegramBotToken, event, title, message, metadata, 'telegram');
      if (task) tasks.push(task);
    } else if (notifications.telegramChatId) {
      tasks.push({
        key: 'telegram',
        channel: 'telegram',
        run: () =>
          sendTelegramMessage(notifications.telegramBotToken, notifications.telegramChatId, `${title}\n\n${message}`),
      });
    }
  }

  if (notifications.ntfyUrl && notifications.ntfyTopic) {
    const base = notifications.ntfyUrl.replace(/\/+$/, '');
    tasks.push({
      key: 'ntfy',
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
      key: 'gotify',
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
      key: 'webhook',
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

  const targetKey = options.channelKey ? String(options.channelKey) : null;
  const filteredTasks = tasks.filter((t) => {
    if (targetKey) return t.key === targetKey;
    return isEventEnabledForChannel(notifications, t.key, event, options.alsoAllowEventKey || null);
  });

  const results = [];
  for (const t of filteredTasks) {
    try {
      await t.run();
      logNotification(t.channel, event, `${title}: ${message}`, 'sent');
      results.push({ key: t.key, channel: t.channel, ok: true });
    } catch (err) {
      logNotification(t.channel, event, `${title}: ${message}`, 'failed', err.message);
      results.push({ key: t.key, channel: t.channel, ok: false, error: err.message });
    }
  }

  if (results.length > 0) {
    broadcastEvent('notification:sent', { event, title, results });
  }
  return results;
}
