import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import tls from 'node:tls';
import { performance } from 'node:perf_hooks';
import { db, getAllSettings } from '../db.js';
import { broadcastEvent } from './sse.js';
import { dispatchNotification } from './notifier.js';
import { isValidHost } from './monitors.js';

const QTYPE_MAP = {
  A: 1,
  NS: 2,
  CNAME: 5,
  MX: 15,
  TXT: 16,
  AAAA: 28,
};

const RCODE_NAMES = {
  0: 'NOERROR',
  1: 'FORMERR',
  2: 'SERVFAIL',
  3: 'NXDOMAIN',
  4: 'NOTIMP',
  5: 'REFUSED',
};

function encodeDnsQuery(domain, recordType = 'A') {
  const clean = String(domain || 'cloudflare.com').replace(/\.$/, '');
  const labels = clean.split('.').filter(Boolean);
  const nameBytes = [];
  for (const label of labels) {
    const lb = Buffer.from(label, 'utf8');
    if (lb.length > 63) throw new Error('DNS label too long');
    nameBytes.push(lb.length, ...lb);
  }
  nameBytes.push(0);

  const header = Buffer.alloc(12);
  const txId = crypto.randomInt(0, 65536);
  header.writeUInt16BE(txId, 0);
  header.writeUInt16BE(0x0100, 2); // Standard recursive query
  header.writeUInt16BE(1, 4); // QDCOUNT = 1

  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(QTYPE_MAP[recordType] || 1, 0);
  tail.writeUInt16BE(1, 2); // IN

  return {
    txId,
    packet: Buffer.concat([header, Buffer.from(nameBytes), tail]),
  };
}

function readDnsName(buf, offset, depth = 0) {
  if (depth > 10 || offset >= buf.length) return { name: '', nextOffset: offset };
  const parts = [];
  let pos = offset;
  let jumped = false;
  let afterJumpOffset = offset;

  while (pos < buf.length) {
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) afterJumpOffset = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) afterJumpOffset = pos + 2;
      jumped = true;
      pos = ptr;
      depth++;
      if (depth > 12) break;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    parts.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
    if (!jumped) afterJumpOffset = pos;
  }

  return { name: parts.join('.'), nextOffset: afterJumpOffset };
}

function decodeDnsResponse(buf) {
  if (!buf || buf.length < 12) throw new Error('Malformed DNS response');
  const txId = buf.readUInt16BE(0);
  const flags = buf.readUInt16BE(2);
  const rcodeNum = flags & 0x0f;
  const rcode = RCODE_NAMES[rcodeNum] || `RCODE_${rcodeNum}`;
  const qdCount = buf.readUInt16BE(4);
  const anCount = buf.readUInt16BE(6);

  let offset = 12;
  for (let i = 0; i < qdCount; i++) {
    const q = readDnsName(buf, offset);
    offset = q.nextOffset + 4;
  }

  const answers = [];
  for (let i = 0; i < anCount && offset + 10 <= buf.length; i++) {
    const nameInfo = readDnsName(buf, offset);
    offset = nameInfo.nextOffset;
    if (offset + 10 > buf.length) break;
    const type = buf.readUInt16BE(offset);
    const rdLength = buf.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + rdLength > buf.length) break;

    const rdata = buf.subarray(offset, offset + rdLength);
    if (type === 1 && rdLength === 4) {
      answers.push(`${rdata[0]}.${rdata[1]}.${rdata[2]}.${rdata[3]}`);
    } else if (type === 28 && rdLength === 16) {
      const groups = [];
      for (let g = 0; g < 16; g += 2) groups.push(rdata.readUInt16BE(g).toString(16));
      answers.push(groups.join(':'));
    } else if (type === 16 && rdLength > 0) {
      const txtLen = rdata[0];
      answers.push(rdata.subarray(1, 1 + txtLen).toString('utf8'));
    } else if (type === 5 || type === 2) {
      answers.push(readDnsName(buf, offset).name);
    } else if (type === 15 && rdLength > 2) {
      const pref = rdata.readUInt16BE(0);
      answers.push(`${pref} ${readDnsName(buf, offset + 2).name}`);
    }
    offset += rdLength;
  }

  return { txId, rcode, answerCount: anCount, answers };
}

function sendUdpDns(host, port, packet, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const family = net.isIPv6(host) ? 'udp6' : 'udp4';
    const socket = dgram.createSocket(family);
    let done = false;
    const finish = (err, data) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(data);
    };

    const timer = setTimeout(() => finish(new Error('UDP DNS timeout')), timeoutMs);
    socket.on('error', (err) => finish(err));
    socket.on('message', (msg) => finish(null, msg));
    socket.send(packet, port || 53, host, (err) => {
      if (err) finish(err);
    });
  });
}

function sendFramedStreamDns(connectFn, packet, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16BE(packet.length, 0);
    const frame = Buffer.concat([lenBuf, packet]);

    let chunks = [];
    let totalLen = 0;
    let expectedLen = null;
    let done = false;

    const socket = connectFn();
    const finish = (err, data) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(data);
    };

    const timer = setTimeout(() => finish(new Error('DNS stream timeout')), timeoutMs);
    socket.on('error', (err) => finish(err));
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      totalLen += chunk.length;
      if (expectedLen === null && totalLen >= 2) {
        const merged = Buffer.concat(chunks);
        expectedLen = merged.readUInt16BE(0);
        if (merged.length >= expectedLen + 2) {
          finish(null, merged.subarray(2, 2 + expectedLen));
        }
      } else if (expectedLen !== null && totalLen >= expectedLen + 2) {
        const merged = Buffer.concat(chunks);
        finish(null, merged.subarray(2, 2 + expectedLen));
      }
    });
    socket.on('close', () => {
      if (!done) finish(new Error('Connection closed before DNS response'));
    });

    const onReady = () => socket.write(frame);
    if (socket instanceof tls.TLSSocket) {
      socket.on('secureConnect', onReady);
    } else {
      socket.on('connect', onReady);
    }
  });
}

async function sendDohDns(urlStr, packet, timeoutMs = 5000) {
  const u = new URL(urlStr);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new Error('DoH target must be https:// or http:// URL');
  }
  const res = await fetch(u.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/dns-message',
      Accept: 'application/dns-message',
    },
    body: packet,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`DoH HTTP ${res.status}`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

export async function probeDnsEndpoint({
  protocol = 'udp',
  target,
  port,
  sni = '',
  domain = 'cloudflare.com',
  recordType = 'A',
}) {
  const { txId, packet } = encodeDnsQuery(domain, recordType);
  const t0 = performance.now();

  let responseBuf;
  if (protocol === 'doh') {
    responseBuf = await sendDohDns(target, packet);
  } else {
    if (!isValidHost(target)) throw new Error('Invalid DNS server host/IP');
    if (protocol === 'dot') {
      const servername = sni ? sni.trim() : net.isIP(target) ? undefined : target;
      responseBuf = await sendFramedStreamDns(
        () => tls.connect({ host: target, port: Number(port) || 853, ...(servername ? { servername } : {}) }),
        packet
      );
    } else if (protocol === 'tcp') {
      responseBuf = await sendFramedStreamDns(
        () => net.createConnection({ host: target, port: Number(port) || 53 }),
        packet
      );
    } else {
      responseBuf = await sendUdpDns(target, Number(port) || 53, packet);
    }
  }

  const latencyMs = Number((performance.now() - t0).toFixed(2));
  const decoded = decodeDnsResponse(responseBuf);
  if (protocol !== 'doh' && decoded.txId !== txId) {
    throw new Error('DNS transaction ID mismatch');
  }

  const status = decoded.rcode === 'NOERROR' ? 'up' : 'degraded';
  return {
    status,
    latency_ms: latencyMs,
    rcode: decoded.rcode,
    answer_count: decoded.answerCount,
    answers: decoded.answers,
    error_message: status === 'degraded' ? `DNS returned ${decoded.rcode}` : null,
  };
}

const lastDnsStatus = new Map();
const dnsTimers = new Map();

export async function checkDnsMonitorNow(monitor) {
  let result;
  try {
    result = await probeDnsEndpoint({
      protocol: monitor.protocol,
      target: monitor.target,
      port: monitor.port,
      sni: monitor.sni || '',
      domain: monitor.test_domain || 'cloudflare.com',
      recordType: monitor.record_type || 'A',
    });
  } catch (err) {
    result = {
      status: 'down',
      latency_ms: null,
      rcode: null,
      answer_count: 0,
      answers: [],
      error_message: err.message,
    };
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO dns_monitor_samples (monitor_id, created_at, status, latency_ms, rcode, answer_count, answers_json, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      monitor.id,
      now,
      result.status,
      result.latency_ms,
      result.rcode,
      result.answer_count,
      JSON.stringify(result.answers || []),
      result.error_message
    );

  const sample = db.prepare('SELECT * FROM dns_monitor_samples WHERE id = ?').get(info.lastInsertRowid);
  broadcastEvent('dns_monitor:sample', { monitorId: monitor.id, sample });

  const prevStatus = lastDnsStatus.get(monitor.id);
  lastDnsStatus.set(monitor.id, result.status);

  if (prevStatus && prevStatus !== result.status) {
    const { notifications } = getAllSettings();
    if (notifications.notifyOnMonitorDown) {
      if (result.status === 'down') {
        dispatchNotification(
          'dns_monitor_down',
          `DNS Monitor Down: ${monitor.name} (${monitor.protocol.toUpperCase()})`,
          `${monitor.target} failed: ${result.error_message || 'Unreachable'}`
        );
      } else if (prevStatus === 'down' && result.status === 'up') {
        dispatchNotification(
          'dns_monitor_recovered',
          `DNS Monitor Recovered: ${monitor.name} (${monitor.protocol.toUpperCase()})`,
          `${monitor.target} is back up (${result.latency_ms} ms, ${result.rcode})`
        );
      }
    }
  }

  return sample;
}

export function reloadDnsMonitorTimers() {
  for (const timer of dnsTimers.values()) {
    clearInterval(timer);
  }
  dnsTimers.clear();

  const monitors = db.prepare('SELECT * FROM dns_monitors WHERE enabled = 1').all();
  for (const m of monitors) {
    const intervalMs = Math.max(15, Number(m.interval_sec) || 60) * 1000;
    const timer = setInterval(() => {
      checkDnsMonitorNow(m).catch(() => {});
    }, intervalMs);
    dnsTimers.set(m.id, timer);
  }
}

export function startDnsMonitors() {
  reloadDnsMonitorTimers();
  const monitors = db.prepare('SELECT * FROM dns_monitors WHERE enabled = 1').all();
  setTimeout(() => {
    for (const m of monitors) {
      checkDnsMonitorNow(m).catch(() => {});
    }
  }, 2000);
}

export function listDnsMonitorsWithStats(hours = 24) {
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const monitors = db.prepare('SELECT * FROM dns_monitors ORDER BY id ASC').all();
  return monitors.map((m) => {
    const latest = db
      .prepare('SELECT * FROM dns_monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(m.id);
    const agg = db
      .prepare(
        `SELECT
           COUNT(*) as samples,
           SUM(CASE WHEN status = 'up' THEN 1 ELSE 0 END) as up_samples,
           AVG(latency_ms) as avg_ms
         FROM dns_monitor_samples
         WHERE monitor_id = ? AND created_at >= ?`
      )
      .get(m.id, since);
    const recentSamples = db
      .prepare(
        'SELECT id, created_at, status, latency_ms, rcode, answer_count FROM dns_monitor_samples WHERE monitor_id = ? ORDER BY created_at DESC LIMIT 40'
      )
      .all(m.id)
      .reverse();

    return {
      ...m,
      enabled: Boolean(m.enabled),
      latest: latest || null,
      uptime_pct: agg.samples > 0 ? Number(((agg.up_samples / agg.samples) * 100).toFixed(2)) : null,
      avg_ms: agg.avg_ms != null ? Number(agg.avg_ms.toFixed(2)) : null,
      samples_count: agg.samples,
      history: recentSamples,
    };
  });
}
