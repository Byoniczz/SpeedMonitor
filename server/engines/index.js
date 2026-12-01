import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { runOoklaTest, listOoklaServers } from './ookla.js';
import { runLibrespeedTest } from './librespeed.js';
import { runIperf3Test } from './iperf3.js';
import { runBuiltinHttpTest } from './builtinHttp.js';

const execFileAsync = promisify(execFile);

async function probeBinary(bin, args = ['--version']) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 4000 });
    const text = (stdout || stderr || '').trim().split(/\r?\n/)[0] || 'installed';
    return { installed: true, version: text };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { installed: false, version: null };
    }
    const text = (err.stdout || err.stderr || '').trim().split(/\r?\n/)[0];
    return { installed: true, version: text || 'installed' };
  }
}

export async function detectCapabilities() {
  const isWin = process.platform === 'win32';
  const [ookla, librespeed, iperf3, ping, traceroute] = await Promise.all([
    probeBinary(config.ooklaBin, ['--version']),
    probeBinary(config.librespeedBin, ['--version']),
    probeBinary(config.iperf3Bin, ['--version']),
    probeBinary('ping', [isWin ? '-n' : '-c', '1', '127.0.0.1']),
    probeBinary(isWin ? 'tracert' : 'traceroute', [isWin ? '/?' : '--version']),
  ]);

  const isOfficialOokla =
    ookla.installed &&
    typeof ookla.version === 'string' &&
    /ookla/i.test(ookla.version);

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    engines: {
      ookla: {
        installed: ookla.installed,
        official: isOfficialOokla,
        version: ookla.version,
        warning:
          ookla.installed && !isOfficialOokla
            ? 'Detected non-official speedtest binary (possibly python speedtest-cli). Install Official Ookla CLI.'
            : null,
      },
      librespeed,
      iperf3,
      'builtin-http': { installed: true, version: 'Cloudflare Edge HTTP/Node fetch' },
    },
    tools: {
      ping: ping.installed,
      traceroute: traceroute.installed,
    },
  };
}

export async function runSpeedtestEngine(settings, overrides = {}, onProgress) {
  const opts = typeof overrides === 'string' ? { engine: overrides } : (overrides || {});
  const engine = opts.engine || settings.engine || 'ookla';
  if (engine === 'ookla') {
    const serverId = opts.serverId !== undefined ? opts.serverId : settings.ooklaServerId;
    return runOoklaTest({ serverId }, onProgress);
  }
  if (engine === 'librespeed') {
    const serverId = opts.serverId !== undefined ? opts.serverId : settings.librespeedServerId;
    return runLibrespeedTest({ serverId }, onProgress);
  }
  if (engine === 'iperf3') {
    return runIperf3Test({ host: settings.iperf3Host, port: settings.iperf3Port }, onProgress);
  }
  if (engine === 'builtin-http') {
    return runBuiltinHttpTest({}, onProgress);
  }
  throw new Error(`Unknown speedtest engine: ${engine}`);
}

export { listOoklaServers };
