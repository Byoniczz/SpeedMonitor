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
  download_latency_ms?: number | null;
  upload_latency_ms?: number | null;
  bufferbloat_grade?: string | null;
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
  download_latency_ms?: number | null;
  upload_latency_ms?: number | null;
  bufferbloat_grade?: string | null;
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

export type NotificationEventKey =
  | 'threshold'
  | 'failure'
  | 'monitorDown'
  | 'outage'
  | 'ipChange'
  | 'briefing'
  | 'success';

export type ChannelRule = Partial<Record<NotificationEventKey, boolean>>;

export interface NotificationSettings {
  serviceUrls: string;
  smtpUrl: string;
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
  notifyOnIpChange: boolean;
  notifyOnOutage: boolean;
  channelRules?: Record<string, ChannelRule>;
}

export interface SlaSettings {
  enabled: boolean;
  contractDownloadMbps: number;
  contractUploadMbps: number;
}

export interface BriefingSettings {
  enabled: boolean;
  frequency: 'daily' | 'weekly';
  time: string;
}

export interface HeartbeatSettings {
  enabled: boolean;
  url: string;
  intervalSec: number;
}

export interface HeartbeatStatus {
  lastSentAt: string | null;
  lastOk: boolean | null;
  lastStatusCode: number | null;
  lastError: string | null;
}

export interface ScheduleConfig {
  mode: 'interval' | 'daily' | 'cron';
  intervalValue: number;
  intervalUnit: 'minutes' | 'hours';
  times: string[];
  days: number[];
  cronExpr: string;
}

export interface FavoriteServer {
  id: string;
  name: string;
  location: string;
  country?: string;
  engine: 'ookla' | 'librespeed';
}

export interface AppSettings {
  engine: EngineId;
  ooklaServerId: string;
  librespeedServerId: string;
  favoriteServers: FavoriteServer[];
  iperf3Host: string;
  iperf3Port: number;
  scheduleEnabled: boolean;
  scheduleCron: string;
  scheduleConfig: ScheduleConfig;
  retentionDays: number;
  language: 'it' | 'en';
  sla: SlaSettings;
  briefing: BriefingSettings;
  heartbeat: HeartbeatSettings;
  thresholds: ThresholdSettings;
  notifications: NotificationSettings;
}

export interface HourlyBucket {
  hour: number;
  count: number;
  avgDownload: number | null;
  avgUpload: number | null;
  avgPing: number | null;
}

export interface OutageItem {
  id: number;
  started_at: string;
  ended_at: string | null;
  duration_sec: number | null;
  reason: string | null;
}

export interface IpHistoryItem {
  id: number;
  ip: string;
  isp: string | null;
  detected_at: string;
}

export interface BenchmarkResultItem {
  id: number;
  batch_id: string;
  created_at: string;
  engine: EngineId;
  server_id: string | null;
  server_name: string | null;
  server_location: string | null;
  status: 'success' | 'failed';
  download_mbps: number | null;
  upload_mbps: number | null;
  ping_ms: number | null;
  jitter_ms: number | null;
  packet_loss: number | null;
  download_latency_ms: number | null;
  upload_latency_ms: number | null;
  bufferbloat_grade: string | null;
  duration_ms: number | null;
  error_message: string | null;
}

export interface BenchmarkBatch {
  id: string;
  created_at: string;
  total_targets: number;
  completed_targets: number;
  status: 'running' | 'completed';
  results: BenchmarkResultItem[];
}

export interface BenchmarkProgress {
  batchId: string;
  startedAt: string;
  total: number;
  completed: number;
  currentIndex: number;
  currentTarget: { engine: EngineId; serverId: string; serverName: string; serverLocation: string };
  phase: string;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  pingMs?: number | null;
}

export interface TracerouteHop {
  hop: number;
  ip: string;
  rtts: number[];
  avgMs: number | null;
  timedOut: boolean;
  raw?: string;
}

export interface TracerouteRun {
  id: number;
  job_id: number;
  host: string;
  trigger_type: 'scheduled' | 'manual';
  created_at: string;
  duration_ms: number | null;
  hop_count: number | null;
  reached: number;
  hops_json?: string;
  raw_output?: string;
  error_message?: string | null;
}

export interface TracerouteJob {
  id: number;
  name: string;
  host: string;
  max_hops: number;
  enabled: boolean;
  scheduleConfig: ScheduleConfig;
  nextRun: string | null;
  running: boolean;
  latest: TracerouteRun | null;
  recentRuns: TracerouteRun[];
}

export type DnsProtocol = 'udp' | 'tcp' | 'dot' | 'doh';

export interface DnsMonitorSample {
  id: number;
  monitor_id: number;
  created_at: string;
  status: 'up' | 'degraded' | 'down';
  latency_ms: number | null;
  rcode: string | null;
  answer_count: number;
  answers_json?: string;
  error_message?: string | null;
}

export interface DnsMonitorItem {
  id: number;
  name: string;
  protocol: DnsProtocol;
  target: string;
  port: number;
  sni?: string;
  test_domain: string;
  record_type: string;
  interval_sec: number;
  enabled: boolean;
  created_at: string;
  latest: DnsMonitorSample | null;
  uptime_pct: number | null;
  avg_ms: number | null;
  samples_count: number;
  history: DnsMonitorSample[];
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
  hourlyHeatmap: HourlyBucket[];
  sla: {
    enabled: boolean;
    contractDownloadMbps: number;
    contractUploadMbps: number;
    downloadPct: number | null;
    uploadPct: number | null;
  };
  outageState: {
    activeOutage: OutageItem | null;
    currentIp: IpHistoryItem | null;
    recentOutages: OutageItem[];
  };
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
  distance?: number | null;
  host: string;
  port: number;
}
