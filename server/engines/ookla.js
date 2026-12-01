import { spawn } from 'node:child_process';
import { config } from '../config.js';
import { computeBufferbloatGrade } from './bufferbloat.js';

function toMbps(bandwidthBytesPerSec) {
  if (typeof bandwidthBytesPerSec !== 'number' || !Number.isFinite(bandwidthBytesPerSec)) return null;
  return Number(((bandwidthBytesPerSec * 8) / 1_000_000).toFixed(2));
}

export function runOoklaTest({ serverId } = {}, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const args = ['--format=json', '--progress=yes', '--accept-license', '--accept-gdpr'];
    if (serverId) {
      args.push('--server-id', String(serverId));
    }

    const child = spawn(config.ooklaBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdoutBuf = '';
    let stderrBuf = '';
    let finalResult = null;
    let lastErrorEvent = null;

    const handleLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (msg.type === 'testStart') {
        onProgress({
          phase: 'connecting',
          progress: 0.05,
          serverName: msg.server?.name || null,
          serverLocation: msg.server?.location || null,
        });
      } else if (msg.type === 'ping') {
        onProgress({
          phase: 'ping',
          progress: 0.1 + (msg.ping?.progress || 0) * 0.15,
          pingMs: typeof msg.ping?.latency === 'number' ? Number(msg.ping.latency.toFixed(2)) : null,
          jitterMs: typeof msg.ping?.jitter === 'number' ? Number(msg.ping.jitter.toFixed(2)) : null,
        });
      } else if (msg.type === 'download') {
        onProgress({
          phase: 'download',
          progress: 0.25 + (msg.download?.progress || 0) * 0.37,
          downloadMbps: toMbps(msg.download?.bandwidth),
          pingMs: typeof msg.download?.latency?.iqm === 'number' ? Number(msg.download.latency.iqm.toFixed(2)) : undefined,
        });
      } else if (msg.type === 'upload') {
        onProgress({
          phase: 'upload',
          progress: 0.62 + (msg.upload?.progress || 0) * 0.36,
          uploadMbps: toMbps(msg.upload?.bandwidth),
        });
      } else if (msg.type === 'result') {
        finalResult = msg;
      } else if (msg.type === 'log' && msg.level === 'error') {
        lastErrorEvent = msg.message || lastErrorEvent;
      } else if (msg.error) {
        lastErrorEvent = msg.error;
      }
    };

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      let idx;
      while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
        const line = stdoutBuf.slice(0, idx);
        stdoutBuf = stdoutBuf.slice(idx + 1);
        handleLine(line);
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Ookla Speedtest CLI timed out after 120s'));
    }, 120_000);

    child.on('error', (err) => {
      clearTimeout(timeout);
      if (err.code === 'ENOENT') {
        reject(new Error(`Official Ookla binary "${config.ooklaBin}" not found. Install it via deploy/lxc/install.sh or switch engine in Settings.`));
      } else {
        reject(err);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (stdoutBuf.trim()) handleLine(stdoutBuf);

      if (code !== 0 || !finalResult) {
        const detail = lastErrorEvent || stderrBuf.trim() || `Ookla CLI exited with code ${code}`;
        reject(new Error(detail));
        return;
      }

      const pingMs = typeof finalResult.ping?.latency === 'number' ? Number(finalResult.ping.latency.toFixed(2)) : null;
      const dlLatRaw = finalResult.download?.latency?.iqm ?? finalResult.download?.latency?.mean;
      const ulLatRaw = finalResult.upload?.latency?.iqm ?? finalResult.upload?.latency?.mean;
      const dlLat = typeof dlLatRaw === 'number' ? Number(dlLatRaw.toFixed(2)) : null;
      const ulLat = typeof ulLatRaw === 'number' ? Number(ulLatRaw.toFixed(2)) : null;

      resolve({
        engine: 'ookla',
        status: 'success',
        download_mbps: toMbps(finalResult.download?.bandwidth),
        upload_mbps: toMbps(finalResult.upload?.bandwidth),
        ping_ms: pingMs,
        jitter_ms: typeof finalResult.ping?.jitter === 'number' ? Number(finalResult.ping.jitter.toFixed(2)) : null,
        packet_loss: typeof finalResult.packetLoss === 'number' ? Number(finalResult.packetLoss.toFixed(2)) : 0,
        download_latency_ms: dlLat,
        upload_latency_ms: ulLat,
        bufferbloat_grade: computeBufferbloatGrade(pingMs, dlLat, ulLat),
        download_bytes: finalResult.download?.bytes ?? null,
        upload_bytes: finalResult.upload?.bytes ?? null,
        duration_ms: Date.now() - startedAt,
        server_id: finalResult.server?.id ? String(finalResult.server.id) : null,
        server_name: finalResult.server?.name || null,
        server_location: finalResult.server?.location || null,
        server_country: finalResult.server?.country || null,
        isp: finalResult.isp || null,
        external_ip: finalResult.interface?.externalIp || null,
        interface_name: finalResult.interface?.name || null,
        result_url: finalResult.result?.url || null,
        raw_json: JSON.stringify(finalResult),
      });
    });
  });
}

async function fetchOoklaPublicServers(query = '') {
  const url = query
    ? `https://www.speedtest.net/api/js/servers?engine=js&search=${encodeURIComponent(query)}&limit=30`
    : 'https://www.speedtest.net/api/js/servers?engine=js&limit=25';
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    throw new Error(`Ookla server directory returned HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data.map((s) => ({
    id: Number(s.id),
    name: s.sponsor || s.name || `Server ${s.id}`,
    location: s.name || '',
    country: s.country || '',
    distance: typeof s.distance === 'number' ? Math.round(s.distance) : null,
    host: s.host || '',
    port: 8080,
  }));
}

function listOoklaCliServers() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      config.ooklaBin,
      ['--servers', '--format=json', '--accept-license', '--accept-gdpr'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (err += c.toString('utf8')));
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Timeout fetching Ookla server list'));
    }, 15_000);

    child.on('error', (e) => {
      clearTimeout(timeout);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        return reject(new Error(err.trim() || `Exited with code ${code}`));
      }
      try {
        const parsed = JSON.parse(out);
        const list = (parsed.servers || []).map((s) => ({
          id: Number(s.id),
          name: s.name || `Server ${s.id}`,
          location: s.location || '',
          country: s.country || '',
          distance: null,
          host: s.host || '',
          port: s.port || 8080,
        }));
        resolve(list);
      } catch (parseErr) {
        reject(new Error(`Failed to parse Ookla servers JSON: ${parseErr.message}`));
      }
    });
  });
}

export async function listOoklaServers(query = '') {
  const q = String(query || '').trim();
  if (q) {
    return await fetchOoklaPublicServers(q);
  }
  try {
    const cliServers = await listOoklaCliServers();
    if (cliServers.length > 0) return cliServers;
  } catch {
    // Fallback to Ookla public directory if CLI is not installed or unavailable
  }
  return await fetchOoklaPublicServers('');
}
