import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

export const config = {
  rootDir: ROOT_DIR,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(ROOT_DIR, process.env.DATA_DIR || './data'),
  distDir: path.join(ROOT_DIR, 'dist'),
  authPassword: process.env.AUTH_PASSWORD || '',
  ooklaBin: process.env.OOKLA_BIN || 'speedtest',
  librespeedBin: process.env.LIBRESPEED_BIN || 'librespeed-cli',
  iperf3Bin: process.env.IPERF3_BIN || 'iperf3',
};
