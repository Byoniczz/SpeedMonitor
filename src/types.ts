export type EngineId = 'ookla' | 'librespeed' | 'iperf3' | 'builtin-http';

export interface SpeedtestResult {
  id: number;
  created_at: string;
  engine: EngineId;
  status: 'success' | 'failed';
  trigger_type: 'manual' | 'scheduled';
  download_mbps: number | null;
  upload_mbps: number | null;
  ping_ms: number | null;
  jitter_ms: number | null;
  packet_loss: number | null;
  download_bytes: number | null;
  upload_bytes: number | null;
  duration_ms: number | null;
  server_id: string | null;
  server_name: string | null;
  server_location: string | null;
  server_country: string | null;
  isp: string | null;
  external_ip: string | null;
  interface_name: string | null;
  result_url: string | null;
  error_message: string | null;
  raw_json?: string | null;
}

export interface ChartPoint {
  id: number;
  created_at: string;
  engine: EngineId;
  download_mbps: number | null;
  upload_mbps: number | null;
  ping_ms: number | null;
  jitter_ms: number | null;
  packet_loss: number | null;
  server_name: string | null;
}

export interface MonitorSample {
  id: number;
  monitor_id: number;
  created_at: string;
  status: 'up' | 'degraded' | 'down';
  packet_loss: number;
  min_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  jitter_ms: number | null;
  error_message?: string | null;
}

export interface MonitorItem {
  id: number;
  name: string;
  host: string;
  type: 'icmp' | 'tcp';
  port: number;
  interval_sec: number;
  packet_count: number;
  enabled: boolean;
  created_at: string;
  latest: MonitorSample | null;
  uptime_pct: number | null;
  avg_ms: number | null;
  avg_loss: number | null;
  avg_jitter: number | null;
  samples_count: number;
  history: MonitorSample[];
}

export interface RunProgress {
  startedAt: string;
  trigger: 'manual' | 'scheduled';
  engine: EngineId;
  phase: string;
  progress: number;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  pingMs?: number | null;
  jitterMs?: number | null;
  serverName?: string | null;
  serverLocation?: string | null;
}

export interface ThresholdSettings {
  enabled: boolean;
  minDownloadMbps: number;
  minUploadMbps: number;
  maxPingMs: number;
  maxPacketLoss: number;
}

export interface NotificationSettings {
  discordWebhook: string;
  slackWebhook: string;
  telegramBotToken: string;
  telegramChatId: string;
  ntfyUrl: string;
  ntfyTopic: string;
  gotifyUrl: string;
  gotifyToken: string;
  customWebhook: string;
  notifyOnSuccess: boolean;
  notifyOnThreshold: boolean;
  notifyOnFailure: boolean;
  notifyOnMonitorDown: boolean;
}

export interface AppSettings {
  engine: EngineId;
  ooklaServerId: string;
  librespeedServerId: string;
  iperf3Host: string;
  iperf3Port: number;
  scheduleEnabled: boolean;
  scheduleCron: string;
  retentionDays: number;
  language: 'it' | 'en';
  thresholds: ThresholdSettings;
  notifications: NotificationSettings;
}

export interface DashboardData {
  stats: {
    count: number;
    avg_download: number | null;
    min_download: number | null;
    max_download: number | null;
    avg_upload: number | null;
    min_upload: number | null;
    max_upload: number | null;
    avg_ping: number | null;
    min_ping: number | null;
    max_ping: number | null;
    avg_jitter: number | null;
    avg_packet_loss: number | null;
    total_runs: number;
    success_rate: number;
    latest: SpeedtestResult | null;
    previous_success: SpeedtestResult | null;
  };
  chartPoints: ChartPoint[];
  monitors: MonitorItem[];
  currentRun: RunProgress | null;
  nextRun: string | null;
  thresholds: ThresholdSettings;
  activeEngine: EngineId;
}

export interface Capabilities {
  platform: string;
  arch: string;
  nodeVersion: string;
  engines: {
    ookla: { installed: boolean; official: boolean; version: string | null; warning: string | null };
    librespeed: { installed: boolean; version: string | null };
    iperf3: { installed: boolean; version: string | null };
    'builtin-http': { installed: boolean; version: string | null };
  };
  tools: {
    ping: boolean;
    traceroute: boolean;
  };
}

export interface OoklaServer {
  id: number;
  name: string;
  location: string;
  country: string;
  host: string;
  port: number;
}
