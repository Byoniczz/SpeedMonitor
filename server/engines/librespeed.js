import { spawn } from 'node:child_process';
import { config } from '../config.js';

export function runLibrespeedTest({ serverId } = {}, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const args = ['--json'];
    if (serverId) {
      args.push('--server', String(serverId));
    }

    onProgress({ phase: 'connecting', progress: 0.1 });
    const child = spawn(config.librespeedBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';

    child.stdout.on('data', (c) => {
      out += c.toString('utf8');
      onProgress({ phase: 'download', progress: 0.5 });
    });
    child.stderr.on('data', (c) => (err += c.toString('utf8')));

    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('librespeed-cli timed out after 120s'));
    }, 120_000);

    child.on('error', (e) => {
      clearTimeout(timeout);
      if (e.code === 'ENOENT') {
        reject(new Error(`LibreSpeed binary "${config.librespeedBin}" not found.`));
      } else {
        reject(e);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        return reject(new Error(err.trim() || `librespeed-cli exited with code ${code}`));
      }
      try {
        const parsed = JSON.parse(out);
        const item = Array.isArray(parsed) ? parsed[0] : parsed;
        if (!item) throw new Error('Empty JSON output from librespeed-cli');
        resolve({
          engine: 'librespeed',
          status: 'success',
          download_mbps: typeof item.download === 'number' ? Number(item.download.toFixed(2)) : null,
          upload_mbps: typeof item.upload === 'number' ? Number(item.upload.toFixed(2)) : null,
          ping_ms: typeof item.ping === 'number' ? Number(item.ping.toFixed(2)) : null,
          jitter_ms: typeof item.jitter === 'number' ? Number(item.jitter.toFixed(2)) : null,
          packet_loss: null,
          download_bytes: item.bytes_received ?? null,
          upload_bytes: item.bytes_sent ?? null,
          duration_ms: Date.now() - startedAt,
          server_id: item.server?.id ? String(item.server.id) : null,
          server_name: item.server?.name || null,
          server_location: item.server?.url || null,
          server_country: null,
          isp: item.client?.isp || null,
          external_ip: item.client?.ip || null,
          interface_name: null,
          result_url: item.share || null,
          raw_json: JSON.stringify(item),
        });
      } catch (e) {
        reject(new Error(`Failed to parse librespeed-cli output: ${e.message}`));
      }
    });
  });
}
