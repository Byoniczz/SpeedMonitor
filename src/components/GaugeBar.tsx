import { Activity, ArrowDown, ArrowUp, Gauge } from 'lucide-react';
import type { RunProgress } from '../types';
import { EngineBadge } from './StatusBadge';

export function GaugeBar({ run }: { run: RunProgress }) {
  const pct = Math.max(4, Math.min(100, Math.round((run.progress || 0) * 100)));
  const phaseLabel: Record<string, string> = {
    initializing: 'Initializing...',
    connecting: 'Selecting server...',
    ping: 'Measuring latency & jitter...',
    download: 'Testing download...',
    upload: 'Testing upload...',
  };

  return (
    <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/60 via-slate-900/90 to-indigo-950/60 p-4 shadow-lg shadow-cyan-950/20">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
            <Gauge className="w-5 h-5 animate-spin" style={{ animationDuration: '3s' }} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">{phaseLabel[run.phase] || run.phase}</span>
              <EngineBadge engine={run.engine} />
            </div>
            <p className="text-xs text-slate-400">
              {run.serverName ? `${run.serverName}${run.serverLocation ? ` · ${run.serverLocation}` : ''}` : 'Connecting to nearest node...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs sm:text-sm">
          {run.pingMs != null && (
            <div className="flex items-center gap-1 text-emerald-300 font-mono">
              <Activity className="w-3.5 h-3.5" />
              {run.pingMs} ms
            </div>
          )}
          {run.downloadMbps != null && (
            <div className="flex items-center gap-1 text-cyan-300 font-mono font-semibold">
              <ArrowDown className="w-3.5 h-3.5" />
              {run.downloadMbps} Mbps
            </div>
          )}
          {run.uploadMbps != null && (
            <div className="flex items-center gap-1 text-indigo-300 font-mono font-semibold">
              <ArrowUp className="w-3.5 h-3.5" />
              {run.uploadMbps} Mbps
            </div>
          )}
          <span className="text-xs font-mono text-slate-300">{pct}%</span>
        </div>
      </div>

      <div className="h-2 w-full rounded-full bg-slate-800/90 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-indigo-400 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
