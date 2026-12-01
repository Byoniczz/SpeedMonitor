import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Clock,
  ExternalLink,
  Globe,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import type { Capabilities, DashboardData, RunProgress } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { GaugeBar } from '../components/GaugeBar';
import { SpeedChart } from '../components/SpeedChart';
import { BufferbloatBadge, EngineBadge, MonitorStatusBadge } from '../components/StatusBadge';

interface DashboardProps {
  data: DashboardData | null;
  capabilities: Capabilities | null;
  liveRun: RunProgress | null;
  range: string;
  onRangeChange: (r: string) => void;
  engineFilter: string;
  onEngineFilterChange: (e: string) => void;
  onRunWithEngine: (engine?: string) => void;
  onOpenResult: (id: number) => void;
  onOpenMonitors: () => void;
  lang: Lang;
}

function DeltaBadge({ current, previous, inverse = false, unit = '' }: { current: number | null | undefined; previous: number | null | undefined; inverse?: boolean; unit?: string }) {
  if (current == null || previous == null || previous === 0) return null;
  const diff = Number((current - previous).toFixed(1));
  if (diff === 0) return null;
  const good = inverse ? diff < 0 : diff > 0;
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-mono font-medium ${good ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
      {diff > 0 ? '+' : ''}
      {diff}
      {unit}
    </span>
  );
}

export function Dashboard({
  data,
  capabilities,
  liveRun,
  range,
  onRangeChange,
  engineFilter,
  onEngineFilterChange,
  onRunWithEngine,
  onOpenResult,
  onOpenMonitors,
  lang,
}: DashboardProps) {
  const t = translations[lang];
  const stats = data?.stats;
  const latest = stats?.latest;
  const prev = stats?.previous_success;
  const activeRun = liveRun || data?.currentRun;

  const ooklaMissing =
    data?.activeEngine === 'ookla' &&
    capabilities &&
    (!capabilities.engines.ookla.installed || !capabilities.engines.ookla.official);

  return (
    <div className="space-y-5">
      {/* Header + Range / Engine filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">{t.dashboard.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">{t.dashboard.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-900/90 border border-white/10 p-1">
            {['24h', '7d', '30d', '90d', 'all'].map((r) => (
              <button
                key={r}
                onClick={() => onRangeChange(r)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  range === r ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {r === 'all' ? t.common.all : r.toUpperCase()}
              </button>
            ))}
          </div>

          <select
            value={engineFilter}
            onChange={(e) => onEngineFilterChange(e.target.value)}
            className="rounded-xl bg-slate-900/90 border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/50"
          >
            <option value="all">{t.common.all}</option>
            <option value="ookla">Ookla CLI</option>
            <option value="librespeed">LibreSpeed</option>
            <option value="iperf3">iperf3</option>
            <option value="builtin-http">HTTP Edge</option>
          </select>
        </div>
      </div>

      {/* Live running progress */}
      {activeRun && <GaugeBar run={activeRun} />}

      {/* Active WAN Outage Banner */}
      {data?.outageState?.activeOutage && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/15 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 animate-pulse" />
            <div>
              <div className="text-sm font-semibold text-rose-200">
                {lang === 'it' ? 'Caduta linea WAN in corso!' : 'Active WAN Outage Detected!'}
              </div>
              <div className="text-xs text-rose-200/80">
                {data.outageState.activeOutage.reason} · {new Date(data.outageState.activeOutage.started_at).toLocaleString()}
              </div>
            </div>
          </div>
          <button
            onClick={onOpenMonitors}
            className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/25 text-rose-100 hover:bg-rose-500/35"
          >
            {t.nav.monitors}
          </button>
        </div>
      )}

      {/* Warning if Official Ookla CLI isn't installed yet */}
      {ooklaMissing && !activeRun && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-200">
                {capabilities.engines.ookla.warning || t.dashboard.ooklaMissingTitle}
              </div>
              <p className="text-xs text-amber-200/80 mt-0.5">{t.dashboard.ooklaMissingDesc}</p>
            </div>
          </div>
          <button
            onClick={() => onRunWithEngine('builtin-http')}
            className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
          >
            {t.dashboard.useBuiltinNow}
          </button>
        </div>
      )}

      {/* Hero KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <ArrowDown className="w-4 h-4 text-cyan-400" />
              {t.dashboard.download}
            </span>
            <DeltaBadge current={latest?.download_mbps} previous={prev?.download_mbps} />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-white">
              {latest?.status === 'success' && latest.download_mbps != null ? latest.download_mbps.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-slate-400">Mbps</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{t.dashboard.avgLabel}</span>
            <span className="font-mono text-cyan-300">
              {stats?.avg_download != null ? `${stats.avg_download.toFixed(1)} Mbps` : '—'}
              {data?.sla?.enabled && data.sla.downloadPct != null ? ` (${data.sla.downloadPct}%)` : ''}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <ArrowUp className="w-4 h-4 text-indigo-400" />
              {t.dashboard.upload}
            </span>
            <DeltaBadge current={latest?.upload_mbps} previous={prev?.upload_mbps} />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-white">
              {latest?.status === 'success' && latest.upload_mbps != null ? latest.upload_mbps.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-slate-400">Mbps</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{t.dashboard.avgLabel}</span>
            <span className="font-mono text-indigo-300">
              {stats?.avg_upload != null ? `${stats.avg_upload.toFixed(1)} Mbps` : '—'}
              {data?.sla?.enabled && data.sla.uploadPct != null ? ` (${data.sla.uploadPct}%)` : ''}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-400" />
              {t.dashboard.ping}
            </span>
            <div className="flex items-center gap-1.5">
              <BufferbloatBadge grade={latest?.bufferbloat_grade} />
              <DeltaBadge current={latest?.ping_ms} previous={prev?.ping_ms} inverse unit="ms" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-white">
              {latest?.status === 'success' && latest.ping_ms != null ? latest.ping_ms.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-slate-400">ms</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Jitter</span>
            <span className="font-mono text-emerald-300">
              {latest?.jitter_ms != null ? `${latest.jitter_ms.toFixed(1)} ms` : '—'}
              {latest?.download_latency_ms != null ? ` · ↓${latest.download_latency_ms}ms` : ''}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              {t.dashboard.packetLoss}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-bold font-mono text-white">
              {latest?.packet_loss != null ? latest.packet_loss.toFixed(1) : '0.0'}
            </span>
            <span className="text-xs text-slate-400">%</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{t.dashboard.successRate}</span>
            <span className="font-mono text-amber-300">
              {stats ? `${stats.success_rate}% (${stats.count}/${stats.total_runs})` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">{t.dashboard.bandwidthChart}</h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
                Download
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-400" />
                Upload
              </span>
            </div>
          </div>
          <SpeedChart
            points={data?.chartPoints || []}
            emptyText={t.dashboard.emptyDesc}
            series={[
              {
                key: 'download_mbps',
                label: 'Download',
                color: '#22d3ee',
                unit: 'Mbps',
                threshold: data?.thresholds?.enabled ? data.thresholds.minDownloadMbps : undefined,
              },
              {
                key: 'upload_mbps',
                label: 'Upload',
                color: '#818cf8',
                unit: 'Mbps',
                threshold: data?.thresholds?.enabled ? data.thresholds.minUploadMbps : undefined,
              },
            ]}
          />
        </div>

        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">{t.dashboard.latencyChart}</h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                Ping
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                Jitter
              </span>
            </div>
          </div>
          <SpeedChart
            points={data?.chartPoints || []}
            emptyText={t.dashboard.emptyDesc}
            series={[
              {
                key: 'ping_ms',
                label: 'Ping',
                color: '#34d399',
                unit: 'ms',
                threshold: data?.thresholds?.enabled ? data.thresholds.maxPingMs : undefined,
              },
              {
                key: 'jitter_ms',
                label: 'Jitter',
                color: '#fbbf24',
                unit: 'ms',
              },
            ]}
          />
        </div>
      </div>

      {/* Hourly Saturation Heatmap (00-23) + SLA & Outage Strip */}
      <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">
              {lang === 'it' ? 'Heatmap Oraria Download (00–23)' : 'Hourly Download Heatmap (00–23)'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
            {data?.sla?.enabled && (
              <span className="font-mono text-cyan-300">
                SLA {data.sla.downloadPct ?? '—'}% ↓ / {data.sla.uploadPct ?? '—'}% ↑
              </span>
            )}
            <span>
              {lang === 'it' ? 'Outage registrati:' : 'Recorded outages:'}{' '}
              <strong className="text-slate-200 font-mono">{data?.outageState?.recentOutages?.length ?? 0}</strong>
            </span>
            {data?.outageState?.currentIp?.ip && (
              <span className="font-mono text-emerald-300">WAN: {data.outageState.currentIp.ip}</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-12 sm:grid-cols-24 gap-1.5">
          {(data?.hourlyHeatmap || []).map((b) => {
            const refMax =
              data?.sla?.enabled && data.sla.contractDownloadMbps > 0
                ? data.sla.contractDownloadMbps
                : stats?.max_download || 100;
            const ratio = b.avgDownload != null && refMax > 0 ? b.avgDownload / refMax : 0;
            let bg = 'bg-slate-800/70 text-slate-500 border-white/5';
            if (b.count > 0) {
              if (ratio >= 0.85) bg = 'bg-emerald-500/25 text-emerald-200 border-emerald-500/35';
              else if (ratio >= 0.6) bg = 'bg-cyan-500/25 text-cyan-200 border-cyan-500/35';
              else if (ratio >= 0.35) bg = 'bg-amber-500/25 text-amber-200 border-amber-500/35';
              else bg = 'bg-rose-500/25 text-rose-200 border-rose-500/35';
            }
            return (
              <div
                key={b.hour}
                title={
                  b.count > 0
                    ? `${String(b.hour).padStart(2, '0')}:00 — Avg ${b.avgDownload} Mbps ↓ / ${b.avgUpload} Mbps ↑ · ${b.avgPing} ms (${b.count} test)`
                    : `${String(b.hour).padStart(2, '0')}:00 — Nessun test`
                }
                className={`rounded-lg border px-1 py-1.5 text-center transition-transform hover:scale-105 ${bg}`}
              >
                <div className="text-[10px] font-mono opacity-80">{String(b.hour).padStart(2, '0')}</div>
                <div className="text-[10px] font-mono font-bold mt-0.5">
                  {b.avgDownload != null ? Math.round(b.avgDownload) : '·'}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Row: Latest Test Details + Active Packet Loss Monitors */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">{t.dashboard.latestTest}</h2>
            {latest && <EngineBadge engine={latest.engine} />}
          </div>

          {!latest ? (
            <div className="py-8 text-center">
              <RefreshCw className="w-7 h-7 text-slate-600 mx-auto mb-2" />
              <div className="text-sm font-medium text-slate-300">{t.dashboard.emptyTitle}</div>
              <p className="text-xs text-slate-500 mt-1">{t.dashboard.emptyDesc}</p>
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1 border-b border-white/5">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Server className="w-3.5 h-3.5" />
                  {t.dashboard.server}
                </span>
                <span className="text-slate-200 font-medium text-right truncate max-w-[180px]">
                  {latest.server_name || '—'} {latest.server_location ? `(${latest.server_location})` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-white/5">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Wifi className="w-3.5 h-3.5" />
                  {t.dashboard.isp}
                </span>
                <span className="text-slate-200">{latest.isp || '—'}</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-white/5">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Globe className="w-3.5 h-3.5" />
                  {t.dashboard.externalIp}
                </span>
                <span className="text-slate-200 font-mono">{latest.external_ip || '—'}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">{t.dashboard.duration}</span>
                <span className="text-slate-300 font-mono">
                  {latest.duration_ms ? `${(latest.duration_ms / 1000).toFixed(1)}s` : '—'}
                </span>
              </div>

              <div className="pt-2 flex items-center justify-between gap-2">
                <button
                  onClick={() => onOpenResult(latest.id)}
                  className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
                >
                  {t.history.details} →
                </button>
                {latest.result_url && (
                  <a
                    href={latest.result_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                  >
                    {t.dashboard.viewOokla}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-2 rounded-2xl border border-white/8 bg-slate-900/70 backdrop-blur-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">{t.dashboard.activeMonitors}</h2>
            <button onClick={onOpenMonitors} className="text-xs font-medium text-cyan-400 hover:text-cyan-300">
              {t.nav.monitors} →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(data?.monitors || []).map((m) => (
              <div key={m.id} className="rounded-xl bg-slate-950/50 border border-white/5 p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">{m.name}</div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {m.host} · {m.type.toUpperCase()}
                    </div>
                  </div>
                  <MonitorStatusBadge status={m.latest?.status} />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5 text-center">
                  <div>
                    <div className="text-[10px] text-slate-500">Ping</div>
                    <div className="text-xs font-mono font-semibold text-slate-200">
                      {m.latest?.avg_ms != null ? `${m.latest.avg_ms} ms` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Loss</div>
                    <div className={`text-xs font-mono font-semibold ${(m.latest?.packet_loss || 0) > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {m.latest?.packet_loss != null ? `${m.latest.packet_loss}%` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">24h</div>
                    <div className="text-xs font-mono font-semibold text-cyan-300">
                      {m.uptime_pct != null ? `${m.uptime_pct}%` : '—'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
