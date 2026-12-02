import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import './db.js';
import apiRouter from './routes/api.js';
import { reloadScheduler } from './services/scheduler.js';
import { startMonitors } from './services/monitors.js';
import { startTracerouteScheduler } from './services/tracerouteScheduler.js';
import { startDnsMonitors } from './services/dnsMonitors.js';
import { reloadBriefingScheduler } from './services/briefing.js';
import { reloadHeartbeatScheduler } from './services/heartbeat.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRouter);

// Serve built frontend in production (or when dist/ exists)
if (fs.existsSync(config.distDir)) {
  app.use(express.static(config.distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(config.distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain').send('SpeedMonitor API is running. Run "npm run build" to serve the web UI.');
  });
}

const server = app.listen(config.port, config.host, () => {
  console.log(`[SpeedMonitor] Listening on http://${config.host}:${config.port}`);
  reloadScheduler();
  startMonitors();
  startTracerouteScheduler();
  startDnsMonitors();
  reloadBriefingScheduler();
  reloadHeartbeatScheduler();
});

const shutdown = () => {
  console.log('[SpeedMonitor] Shutting down...');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
