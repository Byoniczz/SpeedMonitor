import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { computeBufferbloatGrade } from './bufferbloat.js';

const CF_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Origin: 'https://speed.cloudflare.com',
  Referer: 'https://speed.cloudflare.com/',
  Accept: '*/*',
};

async function measurePingSamples(count = 6) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=0&r=${i}`, {
      cache: 'no-store',
      headers: CF_HEADERS,
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new Error(`Ping probe failed with HTTP ${res.status}`);
    await res.arrayBuffer();
    const elapsed = performance.now() - t0;
    if (i > 0) samples.push(elapsed); // discard first cold TLS/DNS sample
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  const diffs = [];
  for (let i = 1; i < samples.length; i++) {
    diffs.push(Math.abs(samples[i] - samples[i - 1]));
  }
  const jitter = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
  return {
    pingMs: Number(avg.toFixed(2)),
    jitterMs: Number(jitter.toFixed(2)),
  };
}

async function probeSingleLoadedPing() {
  try {
    const t0 = performance.now();
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=0&loaded=${Date.now()}`, {
      cache: 'no-store',
      headers: CF_HEADERS,
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    await res.arrayBuffer();
    return Number((performance.now() - t0).toFixed(2));
  } catch {
    return null;
  }
}

async function measureDownload(onSample) {
  // Start small and scale up adaptively within a ~12s phase budget
  let nextBytes = 2_000_000;
  let totalBytes = 0;
  let totalSec = 0;
  const loadedPings = [];
  const phaseStart = performance.now();
  const maxSteps = 4;

  for (let i = 0; i < maxSteps; i++) {
    const bytes = nextBytes;
    const t0 = performance.now();
    const pingPromise = i === 1 ? probeSingleLoadedPing() : null;
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${bytes}&r=${Date.now()}_${i}`, {
      cache: 'no-store',
      headers: CF_HEADERS,
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      if (totalBytes > 0) break;
      throw new Error(`Download probe failed with HTTP ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    if (pingPromise) {
      const lp = await pingPromise;
      if (lp != null) loadedPings.push(lp);
    }
    const elapsedSec = Math.max(0.01, (performance.now() - t0) / 1000);
    totalBytes += buf.byteLength;
    totalSec += elapsedSec;
    const currentMbps = Number(((buf.byteLength * 8) / elapsedSec / 1_000_000).toFixed(2));
    onSample(currentMbps, (i + 1) / maxSteps);

    if (performance.now() - phaseStart > 10_000) break;
    // Target ~2-3s per next chunk, clamped between 2 MB and 25 MB
    const targetBytes = Math.round((currentMbps * 1_000_000 * 2.5) / 8);
    nextBytes = Math.max(2_000_000, Math.min(25_000_000, targetBytes));
  }

  return {
    mbps: Number(((totalBytes * 8) / totalSec / 1_000_000).toFixed(2)),
    bytes: totalBytes,
    loadedPingMs: loadedPings.length ? loadedPings[0] : null,
  };
}

function uploadChunkHttps(bytes) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.alloc(bytes);
    let writeStartedAt = performance.now();
    let settled = false;
    let hardTimer = null;

    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (hardTimer) clearTimeout(hardTimer);
      if (err) reject(err);
      else resolve(val);
    };

    const req = https.request(
      'https://speed.cloudflare.com/__up',
      {
        method: 'POST',
        agent: false, // Cloudflare /__up stalls on HTTP/1.1 keep-alive socket reuse
        headers: {
          ...CF_HEADERS,
          'Content-Type': 'application/octet-stream',
          'Content-Length': bytes,
          Connection: 'close',
        },
        timeout: 10_000,
      },
      (res) => {
        res.resume();
        const finishRes = () => {
          if (res.statusCode && res.statusCode >= 400) {
            done(new Error(`Upload probe failed with HTTP ${res.statusCode}`));
            return;
          }
          const elapsedSec = Math.max(0.01, (performance.now() - writeStartedAt) / 1000);
          done(null, { bytes, elapsedSec });
        };
        res.on('end', finishRes);
        res.on('close', () => {
          if (res.complete) finishRes();
          else done(new Error('Upload response closed prematurely'));
        });
      }
    );

    hardTimer = setTimeout(() => {
      req.destroy(new Error('Upload probe wall-clock timeout'));
    }, 12_000);

    req.on('socket', (sock) => {
      sock.on('secureConnect', () => {
        writeStartedAt = performance.now();
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Upload probe socket timeout'));
    });

    req.on('error', (err) => done(err));
    req.on('close', () => {
      if (!settled) done(new Error('Upload socket closed without response'));
    });

    req.end(payload);
  });
}

async function measureUpload(onSample) {
  let nextBytes = 1_000_000;
  let totalBytes = 0;
  let totalSec = 0;
  let loadedPingMs = null;
  const phaseStart = performance.now();
  const maxSteps = 4;

  for (let i = 0; i < maxSteps; i++) {
    let chunkRes;
    const pingPromise = i === 0 ? probeSingleLoadedPing() : null;
    try {
      chunkRes = await uploadChunkHttps(nextBytes);
    } catch (err) {
      if (totalBytes > 0) break;
      throw err;
    }
    if (pingPromise) {
      loadedPingMs = await pingPromise;
    }

    totalBytes += chunkRes.bytes;
    totalSec += chunkRes.elapsedSec;
    const currentMbps = Number(((chunkRes.bytes * 8) / chunkRes.elapsedSec / 1_000_000).toFixed(2));
    onSample(currentMbps, (i + 1) / maxSteps);

    if (performance.now() - phaseStart > 10_000) break;
    const targetBytes = Math.round((currentMbps * 1_000_000 * 2) / 8);
    nextBytes = Math.max(500_000, Math.min(10_000_000, targetBytes));
  }

  return {
    mbps: Number(((totalBytes * 8) / totalSec / 1_000_000).toFixed(2)),
    bytes: totalBytes,
    loadedPingMs,
  };
}

export async function runBuiltinHttpTest(_opts = {}, onProgress = () => {}) {
  const startedAt = Date.now();
  onProgress({ phase: 'connecting', progress: 0.05, serverName: 'Cloudflare Edge' });

  let meta = {};
  try {
    const metaRes = await fetch('https://speed.cloudflare.com/meta', {
      cache: 'no-store',
      headers: CF_HEADERS,
      signal: AbortSignal.timeout(6_000),
    });
    if (metaRes.ok) meta = await metaRes.json();
  } catch {
    // optional metadata
  }

  const coloCode = typeof meta.colo === 'string' ? meta.colo : meta.colo?.iata || '';
  const coloCity = typeof meta.colo === 'object' ? meta.colo?.city : '';
  const serverLabel = coloCode ? `Cloudflare ${coloCode}` : 'Cloudflare Edge';

  onProgress({ phase: 'ping', progress: 0.15, serverName: coloCity ? `${serverLabel} (${coloCity})` : serverLabel });
  const { pingMs, jitterMs } = await measurePingSamples(6);
  onProgress({ phase: 'ping', progress: 0.25, pingMs, jitterMs });

  const dl = await measureDownload((mbps, frac) => {
    onProgress({ phase: 'download', progress: 0.25 + frac * 0.37, downloadMbps: mbps, pingMs, jitterMs });
  });

  // Immediately transition UI to upload phase before first upload probe finishes
  onProgress({ phase: 'upload', progress: 0.63, downloadMbps: dl.mbps, pingMs, jitterMs });
  const ul = await measureUpload((mbps, frac) => {
    onProgress({ phase: 'upload', progress: 0.63 + frac * 0.35, downloadMbps: dl.mbps, uploadMbps: mbps, pingMs, jitterMs });
  });

  return {
    engine: 'builtin-http',
    status: 'success',
    download_mbps: dl.mbps,
    upload_mbps: ul.mbps,
    ping_ms: pingMs,
    jitter_ms: jitterMs,
    packet_loss: 0,
    download_latency_ms: dl.loadedPingMs,
    upload_latency_ms: ul.loadedPingMs,
    bufferbloat_grade: computeBufferbloatGrade(pingMs, dl.loadedPingMs, ul.loadedPingMs),
    download_bytes: dl.bytes,
    upload_bytes: ul.bytes,
    duration_ms: Date.now() - startedAt,
    server_id: coloCode || 'cf-edge',
    server_name: serverLabel,
    server_location: coloCity || meta.city || 'Anycast',
    server_country: meta.colo?.cca2 || meta.country || null,
    isp: meta.asOrganization || null,
    external_ip: meta.clientIp || null,
    interface_name: null,
    result_url: null,
    raw_json: JSON.stringify({ meta, pingMs, jitterMs, dl, ul }),
  };
}
