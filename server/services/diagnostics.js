import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import dns from 'node:dns/promises';
import { performance } from 'node:perf_hooks';
import { isValidHost, runIcmpPing, runTcpPing } from './monitors.js';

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

export async function runTracerouteDiagnostic({ host }) {
  if (!isValidHost(host)) {
    throw new Error('Invalid hostname or IP address');
  }
  const isWin = process.platform === 'win32';
  const bin = isWin ? 'tracert' : 'traceroute';
  const args = isWin ? ['-d', '-h', '20', '-w', '1200', host] : ['-n', '-m', '20', '-w', '2', host];

  const t0 = performance.now();
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 35_000 });
    return {
      host,
      durationMs: Math.round(performance.now() - t0),
      output: (stdout || stderr || '').trim(),
    };
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Binary "${bin}" not installed on this system.`);
    }
    const out = (err.stdout || err.stderr || '').trim();
    if (out) {
      return {
        host,
        durationMs: Math.round(performance.now() - t0),
        output: out,
      };
    }
    throw err;
  }
}

export async function runDnsDiagnostic({ domain, recordType = 'A', resolverIp = '' }) {
  if (!isValidHost(domain)) {
    throw new Error('Invalid domain name');
  }
  const allowedTypes = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'];
  const type = allowedTypes.includes(recordType) ? recordType : 'A';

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
    resolver: resolverIp || 'system',
    durationMs: Number((performance.now() - t0).toFixed(2)),
    records,
  };
}
