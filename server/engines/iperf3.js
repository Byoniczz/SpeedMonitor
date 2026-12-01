import { spawn } from 'node:child_process';
import { config } from '../config.js';

function runIperfPass(host, port, reverse) {
  return new Promise((resolve, reject) => {
    const args = ['-c', host, '-p', String(port || 5201), '-t', '5', '-P', '4', '-J'];
    if (reverse) args.push('-R');

    const child = spawn(config.iperf3Bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';

    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (err += c.toString('utf8')));

    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('iperf3 timed out after 30s'));
    }, 30_000);

    child.on('error', (e) => {
      clearTimeout(timeout);
      if (e.code === 'ENOENT') {
        reject(new Error(`iperf3 binary "${config.iperf3Bin}" not found.`));
      } else {
        reject(e);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        return reject(new Error(err.trim() || `iperf3 exited with code ${code}`));
      }
      try {
        const parsed = JSON.parse(out);
        if (parsed.error) return reject(new Error(parsed.error));
        resolve(parsed);
      } catch (e) {
        reject(new Error(`Failed to parse iperf3 JSON: ${e.message}`));
      }
    });
  });
}

export async function runIperf3Test({ host, port = 5201 } = {}, onProgress = () => {}) {
  if (!host) {
    throw new Error('iperf3 host is not configured. Set an iperf3 server host in Settings.');
  }
  const startedAt = Date.now();
  onProgress({ phase: 'download', progress: 0.25, serverName: `${host}:${port}` });
  const downData = await runIperfPass(host, port, true);
  const downBps = downData.end?.sum_received?.bits_per_second ?? downData.end?.sum_sent?.bits_per_second ?? 0;
  const downMbps = Number((downBps / 1_000_000).toFixed(2));

  onProgress({ phase: 'upload', progress: 0.65, downloadMbps: downMbps, serverName: `${host}:${port}` });
  const upData = await runIperfPass(host, port, false);
  const upBps = upData.end?.sum_sent?.bits_per_second ?? upData.end?.sum_received?.bits_per_second ?? 0;
  const upMbps = Number((upBps / 1_000_000).toFixed(2));

  const streams = downData.end?.streams || [];
  const rtts = streams
    .map((s) => s.sender?.mean_rtt)
    .filter((v) => typeof v === 'number' && v > 0);
  const pingMs = rtts.length ? Number((rtts.reduce((a, b) => a + b, 0) / rtts.length / 1000).toFixed(2)) : null;

  return {
    engine: 'iperf3',
    status: 'success',
    download_mbps: downMbps,
    upload_mbps: upMbps,
    ping_ms: pingMs,
    jitter_ms: null,
    packet_loss: null,
    download_bytes: downData.end?.sum_received?.bytes ?? null,
    upload_bytes: upData.end?.sum_sent?.bytes ?? null,
    duration_ms: Date.now() - startedAt,
    server_id: `${host}:${port}`,
    server_name: host,
    server_location: `Port ${port}`,
    server_country: null,
    isp: 'iperf3',
    external_ip: downData.start?.connected?.[0]?.local_host || null,
    interface_name: null,
    result_url: null,
    raw_json: JSON.stringify({ download: downData.end, upload: upData.end }),
  };
}
