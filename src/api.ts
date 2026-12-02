import type {
  AppSettings,
  BenchmarkBatch,
  BenchmarkProgress,
  Capabilities,
  DashboardData,
  DnsMonitorItem,
  FavoriteServer,
  HeartbeatStatus,
  IpHistoryItem,
  MonitorItem,
  OoklaServer,
  OutageItem,
  ScheduleConfig,
  SpeedtestResult,
  TracerouteJob,
  TracerouteRun,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  getAuthStatus: () => request<{ authRequired: boolean; authenticated: boolean }>('/api/auth/status'),
  login: (password: string) => request<{ ok: boolean }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getDashboard: (range = '7d', engine = 'all') =>
    request<DashboardData>(`/api/dashboard?range=${encodeURIComponent(range)}&engine=${encodeURIComponent(engine)}`),

  listSpeedtests: (params: { limit?: number; offset?: number; engine?: string; status?: string; range?: string }) => {
    const q = new URLSearchParams();
    if (params.limit) q.set('limit', String(params.limit));
    if (params.offset) q.set('offset', String(params.offset));
    if (params.engine) q.set('engine', params.engine);
    if (params.status) q.set('status', params.status);
    if (params.range) q.set('range', params.range);
    return request<{ items: SpeedtestResult[]; total: number }>(`/api/speedtests?${q.toString()}`);
  },

  getSpeedtest: (id: number) => request<SpeedtestResult>(`/api/speedtests/${id}`),
  deleteSpeedtest: (id: number) => request<{ ok: boolean }>(`/api/speedtests/${id}`, { method: 'DELETE' }),
  runSpeedtest: (engine?: string, serverId?: string) =>
    request<{ started: boolean }>('/api/speedtests/run', {
      method: 'POST',
      body: JSON.stringify({
        ...(engine ? { engine } : {}),
        ...(serverId ? { serverId } : {}),
      }),
    }),

  getCapabilities: () => request<Capabilities>('/api/engines/capabilities'),
  getOoklaServers: (query = '') =>
    request<{ servers: OoklaServer[] }>(
      `/api/engines/ookla/servers${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`
    ),
  getFavoriteServers: () => request<{ favorites: FavoriteServer[] }>('/api/favorites/servers'),
  addFavoriteServer: (server: FavoriteServer) =>
    request<{ favorites: FavoriteServer[] }>('/api/favorites/servers', {
      method: 'POST',
      body: JSON.stringify(server),
    }),
  removeFavoriteServer: (id: string, engine = 'ookla') =>
    request<{ favorites: FavoriteServer[] }>(
      `/api/favorites/servers/${encodeURIComponent(id)}?engine=${encodeURIComponent(engine)}`,
      { method: 'DELETE' }
    ),

  getMonitors: (hours = 24) => request<{ monitors: MonitorItem[] }>(`/api/monitors?hours=${hours}`),
  createMonitor: (body: Partial<MonitorItem>) =>
    request<{ monitor: MonitorItem }>('/api/monitors', { method: 'POST', body: JSON.stringify(body) }),
  updateMonitor: (id: number, body: Partial<MonitorItem>) =>
    request<{ monitor: MonitorItem }>(`/api/monitors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMonitor: (id: number) => request<{ ok: boolean }>(`/api/monitors/${id}`, { method: 'DELETE' }),
  checkMonitor: (id: number) => request<{ sample: unknown }>(`/api/monitors/${id}/check`, { method: 'POST' }),

  runPing: (body: { host: string; mode: 'icmp' | 'tcp'; port?: number; count?: number }) =>
    request<Record<string, unknown>>('/api/diagnostics/ping', { method: 'POST', body: JSON.stringify(body) }),
  runTraceroute: (body: { host: string; maxHops?: number }) =>
    request<{ host: string; durationMs: number; output: string; hopCount?: number; reached?: boolean }>('/api/diagnostics/traceroute', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runDns: (body: {
    domain: string;
    recordType: string;
    resolverIp?: string;
    protocol?: string;
    port?: number;
    sni?: string;
  }) =>
    request<{ domain: string; recordType: string; protocol?: string; resolver: string; durationMs: number; rcode?: string; records: unknown[] }>(
      '/api/diagnostics/dns',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  getDnsMonitors: (hours = 24) => request<{ monitors: DnsMonitorItem[] }>(`/api/dns-monitors?hours=${hours}`),
  createDnsMonitor: (body: Partial<DnsMonitorItem>) =>
    request<{ monitor: DnsMonitorItem }>('/api/dns-monitors', { method: 'POST', body: JSON.stringify(body) }),
  updateDnsMonitor: (id: number, body: Partial<DnsMonitorItem>) =>
    request<{ monitor: DnsMonitorItem }>(`/api/dns-monitors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteDnsMonitor: (id: number) => request<{ ok: boolean }>(`/api/dns-monitors/${id}`, { method: 'DELETE' }),
  checkDnsMonitor: (id: number) => request<{ sample: unknown }>(`/api/dns-monitors/${id}/check`, { method: 'POST' }),

  previewSchedule: (scheduleConfig: ScheduleConfig) =>
    request<{ valid: boolean; error?: string; nextRuns: string[] }>('/api/schedule/preview', {
      method: 'POST',
      body: JSON.stringify({ scheduleConfig }),
    }),

  getTraceroutes: () => request<{ jobs: TracerouteJob[] }>('/api/traceroutes'),
  createTraceroute: (body: {
    name: string;
    host: string;
    max_hops?: number;
    enabled?: boolean;
    scheduleConfig: ScheduleConfig;
  }) => request<{ job: TracerouteJob }>('/api/traceroutes', { method: 'POST', body: JSON.stringify(body) }),
  updateTraceroute: (id: number, body: Partial<TracerouteJob>) =>
    request<{ job: TracerouteJob }>(`/api/traceroutes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTraceroute: (id: number) => request<{ ok: boolean }>(`/api/traceroutes/${id}`, { method: 'DELETE' }),
  runTracerouteJob: (id: number) => request<{ run: TracerouteRun }>(`/api/traceroutes/${id}/run`, { method: 'POST' }),
  getTracerouteRun: (runId: number) => request<{ run: TracerouteRun }>(`/api/traceroutes/runs/${runId}`),

  getSettings: () => request<{ settings: AppSettings; nextRun: string | null; heartbeatStatus?: HeartbeatStatus }>('/api/settings'),
  updateSettings: (partial: Partial<AppSettings>) =>
    request<{ settings: AppSettings; nextRun: string | null; heartbeatStatus?: HeartbeatStatus }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(partial),
    }),
  testHeartbeat: (url?: string) =>
    request<{ result: HeartbeatStatus }>('/api/heartbeat/test', {
      method: 'POST',
      body: JSON.stringify(url ? { url } : {}),
    }),
  testNotifications: (channelKey?: string) =>
    request<{ results: Array<{ key?: string; channel: string; ok: boolean; error?: string }> }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify(channelKey ? { channelKey } : {}),
    }),
  getNotificationLogs: () =>
    request<{
      logs: Array<{
        id: number;
        created_at: string;
        channel: string;
        event: string;
        message: string;
        status: string;
        error_message?: string;
      }>;
    }>('/api/notifications/logs'),

  testBriefing: () =>
    request<{ results: Array<{ channel: string; ok: boolean; error?: string }> }>('/api/briefing/test', {
      method: 'POST',
    }),

  getOutages: () =>
    request<{
      activeOutage: OutageItem | null;
      outages: OutageItem[];
      ipHistory: IpHistoryItem[];
      currentIp: IpHistoryItem | null;
    }>('/api/outages'),

  getBenchmarks: () => request<{ active: BenchmarkProgress | null; batches: BenchmarkBatch[] }>('/api/benchmarks'),
  runBenchmark: (targets: Array<{ engine: string; serverId?: string; serverName?: string; serverLocation?: string }>) =>
    request<{ started: boolean }>('/api/benchmarks/run', { method: 'POST', body: JSON.stringify({ targets }) }),
  deleteBenchmark: (id: string) => request<{ ok: boolean }>(`/api/benchmarks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
