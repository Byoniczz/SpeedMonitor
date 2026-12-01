import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Globe,
  Network,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type {
  DnsMonitorItem,
  DnsProtocol,
  IpHistoryItem,
  MonitorItem,
  MonitorSample,
  OutageItem,
  ScheduleConfig,
  TracerouteHop,
  TracerouteJob,
  TracerouteRun,
} from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { MonitorStatusBadge } from '../components/StatusBadge';
import { ScheduleBuilder } from '../components/ScheduleBuilder';

const DEFAULT_TRACE_SCHEDULE: ScheduleConfig = {
  mode: 'interval',
  intervalValue: 6,
  intervalUnit: 'hours',
  times: ['08:00', '20:00'],
  days: [0, 1, 2, 3, 4, 5, 6],
  cronExpr: '0 */6 * * *',
};

function formatInterval(sec: number) {
  if (sec >= 3600 && sec % 3600 === 0) return `${sec / 3600}h`;
  if (sec >= 60 && sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

function describeSchedule(cfg: ScheduleConfig, lang: Lang) {
  if (cfg.mode === 'interval') {
    const u = cfg.intervalUnit === 'minutes' ? (lang === 'it' ? 'min' : 'm') : lang === 'it' ? 'ore' : 'h';
    return `${lang === 'it' ? 'Ogni' : 'Every'} ${cfg.intervalValue} ${u}`;
  }
  if (cfg.mode === 'daily') {
    return `${cfg.times.join(', ')}`;
  }
  return cfg.cronExpr;
}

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

function DnsSparkline({ samples }: { samples: Array<{ id?: number; status: string; latency_ms: number | null }> }) {
  if (!samples.length) return <div className="h-10 flex items-center text-[11px] text-slate-600">No samples yet</div>;
  const maxMs = Math.max(20, ...samples.map((s) => s.latency_ms || 0));
  const w = 240;
  const h = 38;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-10">
      {samples.map((s, idx) => {
        const barW = Math.max(2, w / Math.max(samples.length, 20) - 1.5);
        const x = (idx / Math.max(1, samples.length - 1)) * (w - barW);
        const barH = s.status === 'down' ? h : Math.max(4, ((s.latency_ms || 1) / maxMs) * (h - 4));
        const y = h - barH;
        const fill = s.status === 'down' ? '#fb7185' : s.status === 'degraded' ? '#fbbf24' : '#38bdf8';
        return <rect key={s.id || idx} x={x} y={y} width={barW} height={barH} rx="1.5" fill={fill} opacity="0.85" />;
      })}
    </svg>
  );
}

const DNS_PRESETS: Array<{ label: string; protocol: DnsProtocol; target: string; port: number; sni: string }> = [
  { label: 'Cloudflare UDP', protocol: 'udp', target: '1.1.1.1', port: 53, sni: '' },
  { label: 'Cloudflare DoT', protocol: 'dot', target: '1.1.1.1', port: 853, sni: 'cloudflare-dns.com' },
  { label: 'Cloudflare DoH', protocol: 'doh', target: 'https://cloudflare-dns.com/dns-query', port: 443, sni: '' },
  { label: 'Google DoT', protocol: 'dot', target: '8.8.8.8', port: 853, sni: 'dns.google' },
  { label: 'Google DoH', protocol: 'doh', target: 'https://dns.google/dns-query', port: 443, sni: '' },
  { label: 'Quad9 DoT', protocol: 'dot', target: '9.9.9.9', port: 853, sni: 'dns.quad9.net' },
  { label: 'Quad9 DoH', protocol: 'doh', target: 'https://dns.quad9.net/dns-query', port: 443, sni: '' },
];

export function Monitors({ lang, refreshSignal }: { lang: Lang; refreshSignal: number }) {
  const t = translations[lang];
  const [subTab, setSubTab] = useState<'ping' | 'dns' | 'traceroute' | 'outages'>('ping');

  // Ping / Packet loss monitors state
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingPingId, setEditingPingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [type, setType] = useState<'icmp' | 'tcp'>('icmp');
  const [port, setPort] = useState(443);
  const [intervalSec, setIntervalSec] = useState(60);
  const [packetCount, setPacketCount] = useState(5);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [err, setErr] = useState('');

  // Scheduled Traceroutes state
  const [jobs, setJobs] = useState<TracerouteJob[]>([]);
  const [showAddTrace, setShowAddTrace] = useState(false);
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [jobName, setJobName] = useState('');
  const [jobHost, setJobHost] = useState('');
  const [jobMaxHops, setJobMaxHops] = useState(20);
  const [jobSchedule, setJobSchedule] = useState<ScheduleConfig>(DEFAULT_TRACE_SCHEDULE);
  const [jobErr, setJobErr] = useState('');
  const [runningJobId, setRunningJobId] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<TracerouteRun | null>(null);
  const [showRawRun, setShowRawRun] = useState(false);

  // DNS monitors state
  const [dnsMonitors, setDnsMonitors] = useState<DnsMonitorItem[]>([]);
  const [showAddDns, setShowAddDns] = useState(false);
  const [editingDnsId, setEditingDnsId] = useState<number | null>(null);
  const [dnsName, setDnsName] = useState('');
  const [dnsProto, setDnsProto] = useState<DnsProtocol>('dot');
  const [dnsTarget, setDnsTarget] = useState('1.1.1.1');
  const [dnsPort, setDnsPort] = useState(853);
  const [dnsSni, setDnsSni] = useState('cloudflare-dns.com');
  const [dnsDomain, setDnsDomain] = useState('cloudflare.com');
  const [dnsInterval, setDnsInterval] = useState(300);
  const [dnsErr, setDnsErr] = useState('');
  const [busyDnsId, setBusyDnsId] = useState<number | null>(null);

  // Outages & Public IP history
  const [outages, setOutages] = useState<OutageItem[]>([]);
  const [activeOutage, setActiveOutage] = useState<OutageItem | null>(null);
  const [ipHistory, setIpHistory] = useState<IpHistoryItem[]>([]);

  const loadAll = async () => {
    const [mRes, tRes, dRes, oRes] = await Promise.all([
      api.getMonitors(24),
      api.getTraceroutes(),
      api.getDnsMonitors(24),
      api.getOutages(),
    ]);
    setMonitors(mRes.monitors);
    setJobs(tRes.jobs);
    setDnsMonitors(dRes.monitors);
    setOutages(oRes.outages);
    setActiveOutage(oRes.activeOutage);
    setIpHistory(oRes.ipHistory);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [refreshSignal]);

  // Ping monitor handlers
  const openCreatePing = () => {
    setEditingPingId(null);
    setName('');
    setHost('');
    setType('icmp');
    setPort(443);
    setIntervalSec(60);
    setPacketCount(5);
    setErr('');
    setShowAdd(true);
  };

  const openEditPing = (m: MonitorItem) => {
    setEditingPingId(m.id);
    setName(m.name);
    setHost(m.host);
    setType(m.type);
    setPort(m.port);
    setIntervalSec(m.interval_sec);
    setPacketCount(m.packet_count);
    setErr('');
    setShowAdd(true);
  };

  const handleSaveMonitor = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const payload = {
        name,
        host,
        type,
        port,
        interval_sec: intervalSec,
        packet_count: packetCount,
      };
      if (editingPingId) {
        await api.updateMonitor(editingPingId, payload);
      } else {
        await api.createMonitor(payload);
      }
      setName('');
      setHost('');
      setEditingPingId(null);
      setShowAdd(false);
      await loadAll();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const handleToggleMonitor = async (m: MonitorItem) => {
    await api.updateMonitor(m.id, { enabled: !m.enabled });
    await loadAll();
  };

  const handleCheckMonitor = async (id: number) => {
    setBusyId(id);
    try {
      await api.checkMonitor(id);
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMonitor = async (id: number) => {
    await api.deleteMonitor(id);
    setMonitors((prev) => prev.filter((m) => m.id !== id));
  };

  // Traceroute job handlers
  const openCreateTrace = () => {
    setEditingJobId(null);
    setJobName('');
    setJobHost('');
    setJobMaxHops(20);
    setJobSchedule(DEFAULT_TRACE_SCHEDULE);
    setJobErr('');
    setShowAddTrace(true);
  };

  const openEditTrace = (job: TracerouteJob) => {
    setEditingJobId(job.id);
    setJobName(job.name);
    setJobHost(job.host);
    setJobMaxHops(job.max_hops);
    setJobSchedule(job.scheduleConfig);
    setJobErr('');
    setShowAddTrace(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setJobErr('');
    try {
      if (editingJobId) {
        await api.updateTraceroute(editingJobId, {
          name: jobName,
          host: jobHost,
          max_hops: jobMaxHops,
          scheduleConfig: jobSchedule,
        });
      } else {
        await api.createTraceroute({
          name: jobName,
          host: jobHost,
          max_hops: jobMaxHops,
          enabled: true,
          scheduleConfig: jobSchedule,
        });
      }
      setShowAddTrace(false);
      await loadAll();
    } catch (error) {
      setJobErr((error as Error).message);
    }
  };

  const handleRunJobNow = async (id: number) => {
    setRunningJobId(id);
    try {
      await api.runTracerouteJob(id);
      await loadAll();
    } finally {
      setRunningJobId(null);
    }
  };

  const handleToggleJob = async (job: TracerouteJob) => {
    await api.updateTraceroute(job.id, { enabled: !job.enabled });
    await loadAll();
  };

  const handleDeleteJob = async (id: number) => {
    await api.deleteTraceroute(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  const handleOpenRun = async (runId: number) => {
    const res = await api.getTracerouteRun(runId);
    setShowRawRun(false);
    setSelectedRun(res.run);
  };

  // DNS monitor handlers
  const openCreateDns = () => {
    setEditingDnsId(null);
    setDnsName('');
    setDnsProto('dot');
    setDnsTarget('1.1.1.1');
    setDnsPort(853);
    setDnsSni('cloudflare-dns.com');
    setDnsDomain('cloudflare.com');
    setDnsInterval(300);
    setDnsErr('');
    setShowAddDns(true);
  };

  const openEditDns = (m: DnsMonitorItem) => {
    setEditingDnsId(m.id);
    setDnsName(m.name);
    setDnsProto(m.protocol);
    setDnsTarget(m.target);
    setDnsPort(m.port);
    setDnsSni(m.sni || '');
    setDnsDomain(m.test_domain);
    setDnsInterval(m.interval_sec);
    setDnsErr('');
    setShowAddDns(true);
  };

  const handleSaveDns = async (e: React.FormEvent) => {
    e.preventDefault();
    setDnsErr('');
    try {
      const payload = {
        name: dnsName,
        protocol: dnsProto,
        target: dnsTarget,
        port: dnsPort,
        sni: dnsSni,
        test_domain: dnsDomain,
        interval_sec: dnsInterval,
      };
      if (editingDnsId) {
        await api.updateDnsMonitor(editingDnsId, payload);
      } else {
        await api.createDnsMonitor(payload);
      }
      setDnsName('');
      setEditingDnsId(null);
      setShowAddDns(false);
      await loadAll();
    } catch (error) {
      setDnsErr((error as Error).message);
    }
  };

  const handleCheckDns = async (id: number) => {
    setBusyDnsId(id);
    try {
      await api.checkDnsMonitor(id);
      await loadAll();
    } finally {
      setBusyDnsId(null);
    }
  };

  const handleToggleDns = async (m: DnsMonitorItem) => {
    await api.updateDnsMonitor(m.id, { enabled: !m.enabled });
    await loadAll();
  };

  const handleDeleteDns = async (id: number) => {
    await api.deleteDnsMonitor(id);
    setDnsMonitors((prev) => prev.filter((m) => m.id !== id));
  };

  const parsedHops: TracerouteHop[] = (() => {
    if (!selectedRun?.hops_json) return [];
    try {
      return JSON.parse(selectedRun.hops_json);
    } catch {
      return [];
    }
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.monitors.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">{t.monitors.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-xl bg-slate-900 border border-white/10 p-1">
            <button
              onClick={() => setSubTab('ping')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'ping' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Ping &amp; Loss ({monitors.length})
            </button>
            <button
              onClick={() => setSubTab('dns')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'dns' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              DNS ({dnsMonitors.length})
            </button>
            <button
              onClick={() => setSubTab('traceroute')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'traceroute' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              {t.tools.scheduledTrace} ({jobs.length})
            </button>
            <button
              onClick={() => setSubTab('outages')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'outages' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldAlert className={`w-3.5 h-3.5 ${activeOutage ? 'text-rose-400 animate-pulse' : ''}`} />
              Outage &amp; IP ({outages.length})
            </button>
          </div>

          {subTab === 'ping' && (
            <button
              onClick={openCreatePing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
            >
              <Plus className="w-4 h-4" />
              {t.monitors.addMonitor}
            </button>
          )}
          {subTab === 'dns' && (
            <button
              onClick={openCreateDns}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
            >
              <Plus className="w-4 h-4" />
              {lang === 'it' ? 'Nuovo Monitor DNS' : 'Add DNS Monitor'}
            </button>
          )}
          {subTab === 'traceroute' && (
            <button
              onClick={openCreateTrace}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
            >
              <Plus className="w-4 h-4" />
              {t.tools.addTraceroute}
            </button>
          )}
        </div>
      </div>

      {/* Sub-tab 1: Ping & Packet Loss */}
      {subTab === 'ping' && (
        <>
          {showAdd && (
            <form onSubmit={handleSaveMonitor} className="rounded-2xl border border-cyan-500/30 bg-slate-900/90 p-4 space-y-3">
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
                  {editingPingId ? t.common.save : t.monitors.create}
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
                      {m.type === 'tcp' ? `:${m.port}` : ''} · {m.type.toUpperCase()} · every {formatInterval(m.interval_sec)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleCheckMonitor(m.id)}
                      disabled={busyId === m.id}
                      title={t.monitors.checkNow}
                      className="p-2 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-white/5"
                    >
                      <RefreshCw className={`w-4 h-4 ${busyId === m.id ? 'animate-spin text-cyan-400' : ''}`} />
                    </button>
                    <button
                      onClick={() => openEditPing(m)}
                      className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-white hover:bg-white/5"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleMonitor(m)}
                      className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                    >
                      {m.enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => handleDeleteMonitor(m.id)}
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
        </>
      )}

      {/* Sub-tab 2: DNS Monitors (UDP / TCP / DoT / DoH) */}
      {subTab === 'dns' && (
        <div className="space-y-4">
          {showAddDns && (
            <form onSubmit={handleSaveDns} className="rounded-2xl border border-cyan-500/30 bg-slate-900/90 p-4 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {DNS_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setDnsName(p.label);
                      setDnsProto(p.protocol);
                      setDnsTarget(p.target);
                      setDnsPort(p.port);
                      setDnsSni(p.sni);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-950 border border-white/10 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <input
                  required
                  value={dnsName}
                  onChange={(e) => setDnsName(e.target.value)}
                  placeholder={lang === 'it' ? 'Nome (es. AdGuard DoT)' : 'Name (e.g. AdGuard DoT)'}
                  className="lg:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
                />
                <select
                  value={dnsProto}
                  onChange={(e) => {
                    const p = e.target.value as DnsProtocol;
                    setDnsProto(p);
                    setDnsPort(p === 'dot' ? 853 : p === 'doh' ? 443 : 53);
                  }}
                  className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
                >
                  <option value="udp">UDP (Standard :53)</option>
                  <option value="tcp">TCP (:53)</option>
                  <option value="dot">DoT (TLS :853)</option>
                  <option value="doh">DoH (HTTPS)</option>
                </select>
                <input
                  required
                  value={dnsTarget}
                  onChange={(e) => setDnsTarget(e.target.value)}
                  placeholder={dnsProto === 'doh' ? 'https://dns.google/dns-query' : '1.1.1.1'}
                  className="lg:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                />
                {dnsProto !== 'doh' ? (
                  <input
                    type="number"
                    value={dnsPort}
                    onChange={(e) => setDnsPort(Number(e.target.value))}
                    placeholder="Port"
                    className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                  />
                ) : (
                  <input
                    type="number"
                    min={15}
                    max={3600}
                    value={dnsInterval}
                    onChange={(e) => setDnsInterval(Number(e.target.value))}
                    placeholder={t.monitors.interval}
                    className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={dnsDomain}
                  onChange={(e) => setDnsDomain(e.target.value)}
                  placeholder={lang === 'it' ? 'Dominio test (es. cloudflare.com)' : 'Query domain'}
                  className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white font-mono"
                />
                {dnsProto === 'dot' && (
                  <input
                    value={dnsSni}
                    onChange={(e) => setDnsSni(e.target.value)}
                    placeholder="TLS SNI (es. cloudflare-dns.com)"
                    className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white font-mono"
                  />
                )}
                {dnsProto !== 'doh' && (
                  <input
                    type="number"
                    min={15}
                    max={86400}
                    value={dnsInterval}
                    onChange={(e) => setDnsInterval(Number(e.target.value))}
                    placeholder={t.monitors.interval}
                    className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white font-mono"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">{t.monitors.interval}:</span>
                {[
                  { label: '1m', sec: 60 },
                  { label: '5m', sec: 300 },
                  { label: '10m', sec: 600 },
                  { label: '30m', sec: 1800 },
                  { label: '1h', sec: 3600 },
                ].map((opt) => (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => setDnsInterval(opt.sec)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                      dnsInterval === opt.sec
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                        : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {dnsErr && <div className="text-xs text-rose-400">{dnsErr}</div>}

              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={() => setShowAddDns(false)} className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white">
                  {t.common.cancel}
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300">
                  {editingDnsId ? t.common.save : t.monitors.create}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {dnsMonitors.map((m) => {
              let answers: string[] = [];
              if (m.latest?.answers_json) {
                try {
                  answers = JSON.parse(m.latest.answers_json);
                } catch {
                  // ignore
                }
              }
              return (
                <div
                  key={m.id}
                  className={`rounded-2xl border bg-slate-900/75 p-4 space-y-3 ${m.enabled ? 'border-white/8' : 'border-white/5 opacity-60'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-white">{m.name}</h3>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono uppercase bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          {m.protocol}{m.protocol !== 'doh' ? ` :${m.port}` : ''}
                        </span>
                        <MonitorStatusBadge status={m.latest?.status} />
                      </div>
                      <p className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                        {m.target} · {m.test_domain} ({m.record_type}) · every {formatInterval(m.interval_sec)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleCheckDns(m.id)}
                        disabled={busyDnsId === m.id}
                        title={t.monitors.checkNow}
                        className="p-2 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-white/5"
                      >
                        <RefreshCw className={`w-4 h-4 ${busyDnsId === m.id ? 'animate-spin text-cyan-400' : ''}`} />
                      </button>
                      <button
                        onClick={() => openEditDns(m)}
                        className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-white hover:bg-white/5"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleToggleDns(m)}
                        className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                      >
                        {m.enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => handleDeleteDns(m.id)}
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <DnsSparkline samples={m.history} />

                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/5 text-center">
                    <div>
                      <div className="text-[10px] text-slate-500">{t.monitors.uptime24h}</div>
                      <div className="text-xs font-mono font-semibold text-cyan-300">
                        {m.uptime_pct != null ? `${m.uptime_pct}%` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Latency</div>
                      <div className="text-xs font-mono font-semibold text-sky-300">
                        {m.latest?.latency_ms != null ? `${m.latest.latency_ms} ms` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">RCODE</div>
                      <div className="text-xs font-mono font-semibold text-emerald-300">
                        {m.latest?.rcode || (m.latest?.status === 'down' ? 'ERR' : '—')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Answer</div>
                      <div className="text-[11px] font-mono text-slate-300 truncate" title={answers.join(', ')}>
                        {answers[0] || m.latest?.error_message || '—'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Scheduled Traceroutes */}
      {subTab === 'traceroute' && (
        <div className="space-y-4">
          {showAddTrace && (
            <form onSubmit={handleSaveJob} className="rounded-2xl border border-cyan-500/30 bg-slate-900/90 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <input
                  required
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  placeholder={t.tools.traceName}
                  className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
                />
                <input
                  required
                  value={jobHost}
                  onChange={(e) => setJobHost(e.target.value)}
                  placeholder={t.tools.hostOrIp}
                  className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                />
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={jobMaxHops}
                  onChange={(e) => setJobMaxHops(Number(e.target.value))}
                  title={t.tools.maxHops}
                  placeholder={t.tools.maxHops}
                  className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                />
              </div>

              <ScheduleBuilder value={jobSchedule} onChange={setJobSchedule} lang={lang} compact />

              {jobErr && <div className="text-xs text-rose-400">{jobErr}</div>}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTrace(false)}
                  className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {jobs.map((job) => (
              <div
                key={job.id}
                className={`rounded-2xl border bg-slate-900/75 p-4 space-y-3 ${
                  job.enabled ? 'border-white/8' : 'border-white/5 opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-white">{job.name}</h3>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-slate-800 text-cyan-300 border border-white/10">
                        {describeSchedule(job.scheduleConfig, lang)}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-400 mt-0.5">
                      {job.host} · max {job.max_hops} hops
                      {job.nextRun ? ` · next ${new Date(job.nextRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleRunJobNow(job.id)}
                      disabled={runningJobId === job.id || job.running}
                      title={t.tools.runNow}
                      className="p-2 rounded-xl text-slate-400 hover:text-cyan-300 hover:bg-white/5"
                    >
                      <RefreshCw className={`w-4 h-4 ${runningJobId === job.id || job.running ? 'animate-spin text-cyan-400' : ''}`} />
                    </button>
                    <button
                      onClick={() => openEditTrace(job)}
                      className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-white hover:bg-white/5"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleToggleJob(job)}
                      className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
                    >
                      {job.enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => handleDeleteJob(job.id)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Recent Runs */}
                <div className="space-y-1.5 pt-2 border-t border-white/5">
                  <div className="text-[11px] text-slate-400 font-medium">{t.tools.recentRuns}</div>
                  {job.recentRuns.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">{t.common.noData}</div>
                  ) : (
                    <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                      {job.recentRuns.map((run) => (
                        <button
                          key={run.id}
                          onClick={() => handleOpenRun(run.id)}
                          className="w-full flex items-center justify-between gap-2 rounded-xl bg-slate-950/60 hover:bg-slate-800/70 border border-white/5 px-3 py-2 text-xs text-left transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            {run.reached ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span className="text-slate-300">
                              {new Date(run.created_at).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px]">
                            <span className="text-cyan-300">{run.hop_count ?? 0} {t.tools.hops}</span>
                            <span className="text-slate-400">
                              {run.duration_ms ? `${(run.duration_ms / 1000).toFixed(1)}s` : '—'}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-tab 4: WAN Outages & Public IP History */}
      {subTab === 'outages' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                {lang === 'it' ? 'Cronologia Outage WAN' : 'WAN Outage Timeline'}
              </h2>
              {activeOutage ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                  OUTAGE IN CORSO
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  LINEA ONLINE
                </span>
              )}
            </div>

            {outages.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                {lang === 'it' ? 'Nessuna caduta linea registrata.' : 'No WAN outages recorded.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {outages.map((o) => (
                  <div key={o.id} className="rounded-xl bg-slate-950/60 border border-white/8 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className={o.ended_at ? 'text-slate-200 font-medium' : 'text-rose-300 font-semibold'}>
                        {new Date(o.started_at).toLocaleString()}
                      </span>
                      <span className="font-mono text-amber-300">
                        {o.duration_sec != null
                          ? o.duration_sec >= 60
                            ? `${Math.floor(o.duration_sec / 60)}m ${o.duration_sec % 60}s`
                            : `${o.duration_sec}s`
                          : 'Ongoing'}
                      </span>
                    </div>
                    {o.reason && <div className="text-[11px] text-slate-400">{o.reason}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">
              {lang === 'it' ? 'Storico Cambio IP Pubblico' : 'Public WAN IP History'}
            </h2>
            {ipHistory.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                {lang === 'it' ? 'Esegui almeno uno speedtest per rilevare l\'IP WAN.' : 'Run a speedtest to record your WAN IP.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {ipHistory.map((item, idx) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/60 border border-white/8 px-3 py-2.5 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-cyan-300">{item.ip}</span>
                        {idx === 0 && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300">
                            Attuale
                          </span>
                        )}
                      </div>
                      {item.isp && <div className="text-[11px] text-slate-400">{item.isp}</div>}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(item.detected_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Traceroute Run Detail Modal */}
      {selectedRun && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setSelectedRun(null)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white font-mono">Traceroute → {selectedRun.host}</h3>
                <p className="text-xs text-slate-400">
                  {new Date(selectedRun.created_at).toLocaleString()} · {selectedRun.hop_count ?? 0} {t.tools.hops} ·{' '}
                  {selectedRun.reached ? t.tools.reached : t.tools.unreachable}
                </p>
              </div>
              <button onClick={() => setSelectedRun(null)} className="p-2 rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedRun.error_message && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                {selectedRun.error_message}
              </div>
            )}

            {parsedHops.length > 0 && (
              <div className="rounded-xl border border-white/10 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">IP / Hop</th>
                      <th className="px-3 py-2">RTT (ms)</th>
                      <th className="px-3 py-2 text-right">Avg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono">
                    {parsedHops.map((h) => (
                      <tr key={h.hop} className={h.timedOut ? 'text-slate-500' : 'text-slate-200'}>
                        <td className="px-3 py-2 text-slate-400">{h.hop}</td>
                        <td className="px-3 py-2">{h.ip}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-400">
                          {h.rtts.length ? h.rtts.map((r) => `${r}`).join(' / ') : '* * *'}
                        </td>
                        <td className="px-3 py-2 text-right text-cyan-300">
                          {h.avgMs != null ? `${h.avgMs} ms` : 'timeout'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedRun.raw_output && (
              <div>
                <button
                  onClick={() => setShowRawRun((v) => !v)}
                  className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  {t.tools.rawOutput}
                </button>
                {showRawRun && (
                  <pre className="mt-2 rounded-xl bg-black/70 border border-white/10 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-60 whitespace-pre-wrap">
                    {selectedRun.raw_output}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
