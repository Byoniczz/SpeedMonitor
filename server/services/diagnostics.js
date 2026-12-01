import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import dns from 'node:dns/promises';
import { performance } from 'node:perf_hooks';
import { isValidHost, runIcmpPing, runTcpPing } from './monitors.js';
import { probeDnsEndpoint } from './dnsMonitors.js';

const execFileAsync = promisify(execFile);

export async function runPingDiagnostic({ host, mode = 'icmp', port = 443, count = 5 }) {
  if (!isValidHost(host)) {
    throw new Error('Invalid hostname or IP address');
  }
  if (mode === 'tcp') {
    return await runTcpPing(host, port, count);
  }
  return await runIcmpPing(host, count);
}

export function parseTracerouteHops(rawOutput, targetHost) {
  const hops = [];
  const lines = String(rawOutput || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Match hop lines starting with hop index: "1  ..."
    const m = line.match(/^(\d{1,2})\s+(.+)$/);
    if (!m) continue;
    const hopNum = Number(m[1]);
    const rest = m[2];

    const rtts = [...rest.matchAll(/(\d+(?:\.\d+)?)\s*ms/gi)].map((r) => Number(r[1]));
    const ipMatch = rest.match(/\b(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]{3,})\b/);
    const ip = ipMatch ? ipMatch[1] : '*';
    const timedOut = ip === '*' && rtts.length === 0;
    const avgMs = rtts.length ? Number((rtts.reduce((a, b) => a + b, 0) / rtts.length).toFixed(2)) : null;

    hops.push({
      hop: hopNum,
      ip,
      rtts,
      avgMs,
      timedOut,
      raw: line,
    });
  }

  const lastHop = hops[hops.length - 1];
  const reached = Boolean(lastHop && !lastHop.timedOut && (lastHop.ip === targetHost || hops.some((h) => h.ip === targetHost)));
  return {
    hops,
    hopCount: hops.length,
    reached: reached || Boolean(lastHop && !lastHop.timedOut),
  };
}

export async function runTracerouteDiagnostic({ host, maxHops = 20 }) {
  if (!isValidHost(host)) {
    throw new Error('Invalid hostname or IP address');
  }
  const safeHops = Math.max(1, Math.min(30, Number(maxHops) || 20));
  const isWin = process.platform === 'win32';
  const bin = isWin ? 'tracert' : 'traceroute';
  const args = isWin
    ? ['-d', '-h', String(safeHops), '-w', '1200', host]
    : ['-n', '-m', String(safeHops), '-w', '2', host];

  const t0 = performance.now();
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 45_000 });
    const output = (stdout || stderr || '').trim();
    const parsed = parseTracerouteHops(output, host);
    return {
      host,
      durationMs: Math.round(performance.now() - t0),
      output,
      ...parsed,
    };
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Binary "${bin}" not installed on this system.`);
    }
    const output = (err.stdout || err.stderr || '').trim();
    if (output) {
      const parsed = parseTracerouteHops(output, host);
      return {
        host,
        durationMs: Math.round(performance.now() - t0),
        output,
        ...parsed,
      };
    }
    throw err;
  }
}

export async function runDnsDiagnostic({
  domain,
  recordType = 'A',
  resolverIp = '',
  protocol = 'system',
  port,
  sni = '',
}) {
  if (!isValidHost(domain)) {
    throw new Error('Invalid domain name');
  }
  const allowedTypes = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'];
  const type = allowedTypes.includes(recordType) ? recordType : 'A';

  if (['udp', 'tcp', 'dot', 'doh'].includes(protocol)) {
    if (!resolverIp) throw new Error('Resolver host or DoH URL is required');
    const res = await probeDnsEndpoint({
      protocol,
      target: resolverIp,
      port,
      sni,
      domain,
      recordType: type,
    });
    return {
      domain,
      recordType: type,
      protocol,
      resolver: resolverIp,
      durationMs: res.latency_ms,
      rcode: res.rcode,
      records: res.answers,
    };
  }

  const resolver = new dns.Resolver();
  if (resolverIp) {
    if (!isValidHost(resolverIp)) throw new Error('Invalid DNS resolver IP');
    resolver.setServers([resolverIp]);
  }

  const t0 = performance.now();
  const records = await resolver.resolve(domain, type);
  return {
    domain,
    recordType: type,
    protocol: 'system',
    resolver: resolverIp || 'system',
    durationMs: Number((performance.now() - t0).toFixed(2)),
    records,
  };
}
