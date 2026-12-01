import type { EngineId } from '../types';

export function EngineBadge({ engine }: { engine: EngineId | string }) {
  const styles: Record<string, string> = {
    ookla: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    librespeed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    iperf3: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'builtin-http': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  };
  const labels: Record<string, string> = {
    ookla: 'Ookla CLI',
    librespeed: 'LibreSpeed',
    iperf3: 'iperf3',
    'builtin-http': 'HTTP Edge',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${styles[engine] || 'bg-slate-800 text-slate-300 border-slate-700'}`}>
      {labels[engine] || engine}
    </span>
  );
}

export function MonitorStatusBadge({ status }: { status?: string | null }) {
  if (status === 'up') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
        UP
      </span>
    );
  }
  if (status === 'degraded') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
        DEGRADED
      </span>
    );
  }
  if (status === 'down') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
        DOWN
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-400 border border-slate-700">
      PENDING
    </span>
  );
}

export function BufferbloatBadge({ grade }: { grade?: string | null }) {
  if (!grade) return null;
  const styles: Record<string, string> = {
    'A+': 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    A: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    B: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    C: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    D: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    F: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  };
  return (
    <span
      title={`Bufferbloat Grade: ${grade}`}
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold font-mono border ${
        styles[grade] || 'bg-slate-800 text-slate-300 border-slate-700'
      }`}
    >
      BB {grade}
    </span>
  );
}
