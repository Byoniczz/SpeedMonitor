import { useEffect, useState } from 'react';
import { CalendarClock, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { ScheduleConfig } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';

interface ScheduleBuilderProps {
  value: ScheduleConfig;
  onChange: (next: ScheduleConfig) => void;
  lang: Lang;
  compact?: boolean;
}

const QUICK_INTERVALS: Array<{ label: string; value: number; unit: 'minutes' | 'hours' }> = [
  { label: '15m', value: 15, unit: 'minutes' },
  { label: '30m', value: 30, unit: 'minutes' },
  { label: '1h', value: 1, unit: 'hours' },
  { label: '2h', value: 2, unit: 'hours' },
  { label: '6h', value: 6, unit: 'hours' },
  { label: '12h', value: 12, unit: 'hours' },
  { label: '24h', value: 24, unit: 'hours' },
];

export function ScheduleBuilder({ value, onChange, lang, compact = false }: ScheduleBuilderProps) {
  const t = translations[lang].schedule;
  const [newTime, setNewTime] = useState('09:00');
  const [preview, setPreview] = useState<{ valid: boolean; error?: string; nextRuns: string[] }>({
    valid: true,
    nextRuns: [],
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      api.previewSchedule(value).then(setPreview).catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [value]);

  const addTime = () => {
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(newTime)) return;
    if (value.times.includes(newTime)) return;
    const nextTimes = [...value.times, newTime].sort();
    onChange({ ...value, times: nextTimes });
  };

  const removeTime = (tm: string) => {
    if (value.times.length <= 1) return;
    onChange({ ...value, times: value.times.filter((x) => x !== tm) });
  };

  const toggleDay = (d: number) => {
    const exists = value.days.includes(d);
    if (exists && value.days.length <= 1) return;
    const nextDays = exists ? value.days.filter((x) => x !== d) : [...value.days, d].sort();
    onChange({ ...value, days: nextDays });
  };

  return (
    <div className={`space-y-3 ${compact ? 'text-xs' : 'text-sm'}`}>
      {/* Mode Switcher */}
      <div className="inline-flex flex-wrap rounded-xl bg-slate-950 border border-white/10 p-1 gap-1">
        {(['interval', 'daily', 'cron'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onChange({ ...value, mode: m })}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              value.mode === m ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            {m === 'interval' ? t.modeInterval : m === 'daily' ? t.modeDaily : t.modeCron}
          </button>
        ))}
      </div>

      {/* Mode 1: Every X minutes / hours */}
      {value.mode === 'interval' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">{t.every}</span>
            <input
              type="number"
              min={1}
              max={10080}
              value={value.intervalValue}
              onChange={(e) => onChange({ ...value, intervalValue: Math.max(1, Number(e.target.value) || 1) })}
              className="w-24 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
            <select
              value={value.intervalUnit}
              onChange={(e) => onChange({ ...value, intervalUnit: e.target.value as 'minutes' | 'hours' })}
              className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
            >
              <option value="minutes">{t.minutes}</option>
              <option value="hours">{t.hours}</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_INTERVALS.map((q) => {
              const active = value.intervalValue === q.value && value.intervalUnit === q.unit;
              return (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => onChange({ ...value, intervalValue: q.value, intervalUnit: q.unit })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                      : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mode 2: Specific times of day + days of week */}
      {value.mode === 'daily' && (
        <div className="space-y-3">
          <div>
            <div className="text-xs text-slate-400 mb-1.5">{t.timesOfDay}</div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              {value.times.map((tm) => (
                <span
                  key={tm}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 font-mono text-xs"
                >
                  {tm}
                  {value.times.length > 1 && (
                    <button type="button" onClick={() => removeTime(tm)} className="text-cyan-300/70 hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="rounded-xl bg-slate-950 border border-white/10 px-3 py-1.5 text-xs text-white font-mono"
              />
              <button
                type="button"
                onClick={addTime}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.addTime}
              </button>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400 mb-1.5">{t.daysOfWeek}</div>
            <div className="flex flex-wrap gap-1.5">
              {t.daysShort.map((label, dayIdx) => {
                const active = value.days.includes(dayIdx);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleDay(dayIdx)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                      active
                        ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
                        : 'bg-slate-950 border-white/10 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mode 3: Custom Cron */}
      {value.mode === 'cron' && (
        <div>
          <label className="block text-xs text-slate-400 mb-1">{t.cronExpr}</label>
          <input
            value={value.cronExpr}
            onChange={(e) => onChange({ ...value, cronExpr: e.target.value })}
            placeholder="0 * * * *"
            className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
          />
        </div>
      )}

      {/* Next Run Preview */}
      <div className="rounded-xl bg-slate-950/70 border border-white/5 px-3 py-2 text-[11px]">
        {!preview.valid ? (
          <span className="text-rose-400">{t.invalidCron}: {preview.error}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
            <span className="inline-flex items-center gap-1 text-cyan-300 font-medium">
              <CalendarClock className="w-3.5 h-3.5" />
              {t.nextRuns}:
            </span>
            {preview.nextRuns.map((iso) => (
              <span key={iso} className="font-mono text-slate-300">
                {new Date(iso).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
