import { performance } from 'node:perf_hooks';

async function measurePingSamples(count = 6) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    const res = await fetch('https://speed.cloudflare.com/__down?bytes=0', { cache: 'no-store' });
    await res.arrayBuffer();
    const elapsed = performance.now() - t0;
    if (i > 0) samples.push(elapsed); // discard cold TLS handshake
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

async function measureDownload(onSample) {
  const sizes = [5_000_000, 15_000_000, 25_000_000];
  let totalBytes = 0;
  let totalSec = 0;

  for (let i = 0; i < sizes.length; i++) {
    const bytes = sizes[i];
    const t0 = performance.now();
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${bytes}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Download probe failed with HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const elapsedSec = (performance.now() - t0) / 1000;
    totalBytes += buf.byteLength;
    totalSec += elapsedSec;
    const currentMbps = Number(((buf.byteLength * 8) / elapsedSec / 1_000_000).toFixed(2));
    onSample(currentMbps, (i + 1) / sizes.length);
  }
  return {
    mbps: Number(((totalBytes * 8) / totalSec / 1_000_000).toFixed(2)),
    bytes: totalBytes,
  };
}

async function measureUpload(onSample) {
  const sizes = [2_000_000, 6_000_000, 10_000_000];
  let totalBytes = 0;
  let totalSec = 0;

  for (let i = 0; i < sizes.length; i++) {
    const payload = new Uint8Array(sizes[i]);
    const t0 = performance.now();
    const res = await fetch('https://speed.cloudflare.com/__up', {
      method: 'POST',
      body: payload,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    if (!res.ok) throw new Error(`Upload probe failed with HTTP ${res.status}`);
    await res.text();
    const elapsedSec = (performance.now() - t0) / 1000;
    totalBytes += sizes[i];
    totalSec += elapsedSec;
    const currentMbps = Number(((sizes[i] * 8) / elapsedSec / 1_000_000).toFixed(2));
    onSample(currentMbps, (i + 1) / sizes.length);
  }
  return {
    mbps: Number(((totalBytes * 8) / totalSec / 1_000_000).toFixed(2)),
    bytes: totalBytes,
  };
}

export async function runBuiltinHttpTest(_opts = {}, onProgress = () => {}) {
  const startedAt = Date.now();
  onProgress({ phase: 'connecting', progress: 0.05, serverName: 'Cloudflare Edge' });

  let meta = {};
  try {
    const metaRes = await fetch('https://speed.cloudflare.com/meta', { cache: 'no-store' });
    if (metaRes.ok) meta = await metaRes.json();
  } catch {
    // optional metadata
  }

  onProgress({ phase: 'ping', progress: 0.15, serverName: meta.colo ? `Cloudflare (${meta.colo})` : 'Cloudflare Edge' });
  const { pingMs, jitterMs } = await measurePingSamples(6);
  onProgress({ phase: 'ping', progress: 0.25, pingMs, jitterMs });

  const dl = await measureDownload((mbps, frac) => {
    onProgress({ phase: 'download', progress: 0.25 + frac * 0.37, downloadMbps: mbps, pingMs, jitterMs });
  });

  const ul = await measureUpload((mbps, frac) => {
    onProgress({ phase: 'upload', progress: 0.62 + frac * 0.36, downloadMbps: dl.mbps, uploadMbps: mbps, pingMs, jitterMs });
  });

  return {
    engine: 'builtin-http',
    status: 'success',
    download_mbps: dl.mbps,
    upload_mbps: ul.mbps,
    ping_ms: pingMs,
    jitter_ms: jitterMs,
    packet_loss: 0,
    download_bytes: dl.bytes,
    upload_bytes: ul.bytes,
    duration_ms: Date.now() - startedAt,
    server_id: meta.colo || 'cf-edge',
    server_name: meta.colo ? `Cloudflare ${meta.colo}` : 'Cloudflare Edge',
    server_location: meta.city || 'Anycast',
    server_country: meta.country || null,
    isp: meta.asOrganization || null,
    external_ip: meta.clientIp || null,
    interface_name: null,
    result_url: null,
    raw_json: JSON.stringify({ meta, pingMs, jitterMs, dl, ul }),
  };
}
