import { useMemo, useRef, useState } from 'react';
import type { ChartPoint } from '../types';

export interface SeriesConfig {
  key: 'download_mbps' | 'upload_mbps' | 'ping_ms' | 'jitter_ms';
  label: string;
  color: string;
  unit: string;
  threshold?: number;
}

interface SpeedChartProps {
  points: ChartPoint[];
  series: SeriesConfig[];
  height?: number;
  emptyText: string;
}

export function SpeedChart({ points, series, height = 240, emptyText }: SpeedChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 720;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { maxVal, yTicks, paths } = useMemo(() => {
    const vals: number[] = [];
    for (const p of points) {
      for (const s of series) {
        const v = p[s.key];
        if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
      }
    }
    for (const s of series) {
      if (typeof s.threshold === 'number' && s.threshold > 0) vals.push(s.threshold);
    }

    const rawMax = vals.length ? Math.max(...vals) : 100;
    const niceMax = Math.max(10, Math.ceil((rawMax * 1.12) / 10) * 10);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(niceMax * t));

    const built = series.map((s) => {
      const coords: Array<{ x: number; y: number; val: number }> = [];
      const count = points.length;
      points.forEach((p, i) => {
        const v = p[s.key];
        if (typeof v !== 'number' || !Number.isFinite(v)) return;
        const x = count === 1 ? padLeft + innerW / 2 : padLeft + (i / (count - 1)) * innerW;
        const y = padTop + innerH - (v / niceMax) * innerH;
        coords.push({ x, y, val: v });
      });

      const linePath = coords
        .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
        .join(' ');
      const areaPath =
        coords.length > 1
          ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padTop + innerH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + innerH).toFixed(1)} Z`
          : '';

      return { ...s, coords, linePath, areaPath };
    });

    return { maxVal: niceMax, yTicks: ticks, paths: built };
  }, [points, series, innerW, innerH]);

  if (points.length === 0) {
    return (
      <div className="flex items-center justify-center text-sm text-slate-500" style={{ height }}>
        {emptyText}
      </div>
    );
  }

  const updatePointer = (clientX: number) => {
    const el = containerRef.current;
    if (!el || points.length === 0) return;
    const rect = el.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + innerW, relX));
    const ratio = points.length === 1 ? 0 : (clamped - padLeft) / innerW;
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const activePoint = hoverIdx != null ? points[hoverIdx] : null;
  const activeX =
    hoverIdx != null
      ? points.length === 1
        ? padLeft + innerW / 2
        : padLeft + (hoverIdx / (points.length - 1)) * innerW
      : null;

  const formatShortTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div
      ref={containerRef}
      className="relative select-none touch-pan-y"
      onMouseMove={(e) => updatePointer(e.clientX)}
      onMouseLeave={() => setHoverIdx(null)}
      onTouchStart={(e) => e.touches[0] && updatePointer(e.touches[0].clientX)}
      onTouchMove={(e) => e.touches[0] && updatePointer(e.touches[0].clientX)}
      onTouchEnd={() => setHoverIdx(null)}
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        <defs>
          {paths.map((s) => (
            <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal grid lines + Y labels */}
        {yTicks.map((tick) => {
          const y = padTop + innerH - (tick / maxVal) * innerH;
          return (
            <g key={tick}>
              <line x1={padLeft} y1={y} x2={padLeft + innerW} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
              <text x={padLeft - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#64748b">
                {tick}
              </text>
            </g>
          );
        })}

        {/* Optional threshold lines */}
        {paths.map((s) => {
          if (!s.threshold || s.threshold <= 0 || s.threshold > maxVal) return null;
          const ty = padTop + innerH - (s.threshold / maxVal) * innerH;
          return (
            <line
              key={`th-${s.key}`}
              x1={padLeft}
              y1={ty}
              x2={padLeft + innerW}
              y2={ty}
              stroke={s.color}
              strokeOpacity="0.55"
              strokeWidth="1.2"
              strokeDasharray="5 4"
            />
          );
        })}

        {/* Area & Line paths */}
        {paths.map((s) => (
          <g key={s.key}>
            {s.areaPath && <path d={s.areaPath} fill={`url(#grad-${s.key})`} />}
            {s.linePath && (
              <path
                d={s.linePath}
                fill="none"
                stroke={s.color}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {s.coords.length === 1 && (
              <circle cx={s.coords[0].x} cy={s.coords[0].y} r="4" fill={s.color} />
            )}
          </g>
        ))}

        {/* X axis first/mid/last labels */}
        {points.length > 0 && (
          <>
            <text x={padLeft} y={height - 6} fontSize="10" fill="#64748b" textAnchor="start">
              {formatShortTime(points[0].created_at)}
            </text>
            {points.length > 2 && (
              <text x={padLeft + innerW} y={height - 6} fontSize="10" fill="#64748b" textAnchor="end">
                {formatShortTime(points[points.length - 1].created_at)}
              </text>
            )}
          </>
        )}

        {/* Active hover crosshair */}
        {activeX != null && activePoint && (
          <g>
            <line x1={activeX} y1={padTop} x2={activeX} y2={padTop + innerH} stroke="rgba(226,232,240,0.35)" strokeWidth="1" />
            {paths.map((s) => {
              const val = activePoint[s.key];
              if (typeof val !== 'number') return null;
              const cy = padTop + innerH - (val / maxVal) * innerH;
              return <circle key={`dot-${s.key}`} cx={activeX} cy={cy} r="4.5" fill={s.color} stroke="#0f172a" strokeWidth="2" />;
            })}
          </g>
        )}
      </svg>

      {/* Floating Tooltip */}
      {activePoint && hoverIdx != null && (
        <div
          className="pointer-events-none absolute top-2 z-20 rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md"
          style={{
            left: hoverIdx > points.length / 2 ? '12px' : 'auto',
            right: hoverIdx <= points.length / 2 ? '12px' : 'auto',
          }}
        >
          <div className="font-medium text-slate-300 mb-1">
            {new Date(activePoint.created_at).toLocaleString()}
          </div>
          <div className="space-y-0.5">
            {series.map((s) => {
              const val = activePoint[s.key];
              return (
                <div key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-slate-400">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {val != null ? `${val} ${s.unit}` : '—'}
                  </span>
                </div>
              );
            })}
          </div>
          {activePoint.server_name && (
            <div className="mt-1 pt-1 border-t border-white/10 text-[10px] text-slate-400 truncate max-w-[200px]">
              {activePoint.server_name}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
