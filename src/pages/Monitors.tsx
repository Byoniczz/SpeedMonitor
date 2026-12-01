import { useEffect, useState } from 'react';
import { Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { MonitorItem, MonitorSample } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { MonitorStatusBadge } from '../components/StatusBadge';

function MiniSparkline({ samples }: { samples: MonitorSample[] }) {
  if (!samples.length) return <div className="h-10 flex items-center text-[11px] text-slate-600">No samples yet</div>;
  const maxMs = Math.max(20, ...samples.map((s) => s.avg_ms || 0));
  const w = 240;
  const h = 38;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-10">
      {samples.map((s, idx) => {
        const barW = Math.max(2, w / Math.max(samples.length, 20) - 1.5);
        const x = (idx / Math.max(1, samples.length - 1)) * (w - barW);
        const barH = s.status === 'down' ? h : Math.max(4, ((s.avg_ms || 1) / maxMs) * (h - 4));
        const y = h - barH;
        const fill = s.status === 'down' ? '#fb7185' : s.status === 'degraded' ? '#fbbf24' : '#34d399';
        return <rect key={s.id || idx} x={x} y={y} width={barW} height={barH} rx="1.5" fill={fill} opacity="0.85" />;
      })}
    </svg>
  );
}

export function Monitors({ lang, refreshSignal }: { lang: Lang; refreshSignal: number }) {
  const t = translations[lang];
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [type, setType] = useState<'icmp' | 'tcp'>('icmp');
  const [port, setPort] = useState(443);
  const [intervalSec, setIntervalSec] = useState(60);
  const [packetCount, setPacketCount] = useState(5);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [err, setErr] = useState('');

  const load = async () => {
    const res = await api.getMonitors(24);
    setMonitors(res.monitors);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await api.createMonitor({
        name,
        host,
        type,
        port,
        interval_sec: intervalSec,
        packet_count: packetCount,
      });
      setName('');
      setHost('');
      setShowAdd(false);
      await load();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const handleToggle = async (m: MonitorItem) => {
    await api.updateMonitor(m.id, { enabled: !m.enabled });
    await load();
  };

  const handleCheck = async (id: number) => {
    setBusyId(id);
    try {
      await api.checkMonitor(id);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    await api.deleteMonitor(id);
    setMonitors((prev) => prev.filter((m) => m.id !== id));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.monitors.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">{t.monitors.subtitle}</p>
        </div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          {t.monitors.addMonitor}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-cyan-500/30 bg-slate-900/90 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              required
              placeholder={t.monitors.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="lg:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
            />
            <input
              required
              placeholder={t.monitors.host}
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="lg:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'icmp' | 'tcp')}
              className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
            >
              <option value="icmp">ICMP Ping</option>
              <option value="tcp">TCP Connect</option>
            </select>
            {type === 'tcp' ? (
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                placeholder={t.monitors.port}
                className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            ) : (
              <input
                type="number"
                min={15}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                placeholder={t.monitors.interval}
                className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            )}
            <input
              type="number"
              min={1}
              max={20}
              value={packetCount}
              onChange={(e) => setPacketCount(Number(e.target.value))}
              placeholder={t.monitors.packets}
              title={t.monitors.packets}
              className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          {err && <div className="text-xs text-rose-400">{err}</div>}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white">
              {t.common.cancel}
            </button>
            <button type="submit" className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300">
              {t.monitors.create}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {monitors.map((m) => (
          <div key={m.id} className={`rounded-2xl border bg-slate-900/75 p-4 space-y-3 ${m.enabled ? 'border-white/8' : 'border-white/5 opacity-60'}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-white">{m.name}</h3>
                  <MonitorStatusBadge status={m.latest?.status} />
                </div>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  {m.host}
                  {m.type === 'tcp' ? `:${m.port}` : ''} · {m.type.toUpperCase()} · every {m.interval_sec}s
                </p>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleCheck(m.id)}
                  disabled={busyId === m.id}
                  title={t.monitors.checkNow}
                  className="p-2 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-white/5"
                >
                  <RefreshCw className={`w-4 h-4 ${busyId === m.id ? 'animate-spin text-cyan-400' : ''}`} />
                </button>
                <button
                  onClick={() => handleToggle(m)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                >
                  {m.enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => handleDelete(m.id)}
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <MiniSparkline samples={m.history} />

            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/5 text-center">
              <div>
                <div className="text-[10px] text-slate-500">{t.monitors.uptime24h}</div>
                <div className="text-xs font-mono font-semibold text-cyan-300">
                  {m.uptime_pct != null ? `${m.uptime_pct}%` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">{t.monitors.avgPing}</div>
                <div className="text-xs font-mono font-semibold text-emerald-300">
                  {m.avg_ms != null ? `${m.avg_ms} ms` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">{t.monitors.loss}</div>
                <div className={`text-xs font-mono font-semibold ${(m.latest?.packet_loss || 0) > 0 ? 'text-rose-300' : 'text-slate-200'}`}>
                  {m.latest?.packet_loss != null ? `${m.latest.packet_loss}%` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">{t.monitors.jitter}</div>
                <div className="text-xs font-mono font-semibold text-amber-300">
                  {m.avg_jitter != null ? `${m.avg_jitter} ms` : '—'}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
