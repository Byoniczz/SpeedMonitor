import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Globe,
  Network,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type { ScheduleConfig, TracerouteHop, TracerouteJob, TracerouteRun } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { ScheduleBuilder } from '../components/ScheduleBuilder';

const DEFAULT_TRACE_SCHEDULE: ScheduleConfig = {
  mode: 'interval',
  intervalValue: 6,
  intervalUnit: 'hours',
  times: ['08:00', '20:00'],
  days: [0, 1, 2, 3, 4, 5, 6],
  cronExpr: '0 */6 * * *',
};

function describeSchedule(cfg: ScheduleConfig, lang: Lang) {
  if (cfg.mode === 'interval') {
    const u = cfg.intervalUnit === 'minutes' ? (lang === 'it' ? 'min' : 'm') : (lang === 'it' ? 'ore' : 'h');
    return `${lang === 'it' ? 'Ogni' : 'Every'} ${cfg.intervalValue} ${u}`;
  }
  if (cfg.mode === 'daily') {
    return `${cfg.times.join(', ')}`;
  }
  return cfg.cronExpr;
}

export function Tools({ lang, refreshSignal }: { lang: Lang; refreshSignal: number }) {
  const t = translations[lang];
  const [section, setSection] = useState<'scheduled' | 'manual'>('scheduled');

  // Scheduled Traceroutes state
  const [jobs, setJobs] = useState<TracerouteJob[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [jobName, setJobName] = useState('');
  const [jobHost, setJobHost] = useState('');
  const [jobMaxHops, setJobMaxHops] = useState(20);
  const [jobSchedule, setJobSchedule] = useState<ScheduleConfig>(DEFAULT_TRACE_SCHEDULE);
  const [jobErr, setJobErr] = useState('');
  const [runningJobId, setRunningJobId] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<TracerouteRun | null>(null);
  const [showRawRun, setShowRawRun] = useState(false);

  // Manual Diagnostics state
  const [activeTool, setActiveTool] = useState<'ping' | 'traceroute' | 'dns'>('ping');
  const [host, setHost] = useState('1.1.1.1');
  const [pingMode, setPingMode] = useState<'icmp' | 'tcp'>('icmp');
  const [port, setPort] = useState(443);
  const [domain, setDomain] = useState('cloudflare.com');
  const [recordType, setRecordType] = useState('A');
  const [resolverIp, setResolverIp] = useState('1.1.1.1');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string>('');
  const [error, setError] = useState<string>('');

  const loadJobs = async () => {
    const res = await api.getTraceroutes();
    setJobs(res.jobs);
  };

  useEffect(() => {
    loadJobs().catch(() => {});
  }, [refreshSignal]);

  const openCreateForm = () => {
    setEditingJobId(null);
    setJobName('');
    setJobHost('');
    setJobMaxHops(20);
    setJobSchedule(DEFAULT_TRACE_SCHEDULE);
    setJobErr('');
    setShowAdd(true);
  };

  const openEditForm = (job: TracerouteJob) => {
    setEditingJobId(job.id);
    setJobName(job.name);
    setJobHost(job.host);
    setJobMaxHops(job.max_hops);
    setJobSchedule(job.scheduleConfig);
    setJobErr('');
    setShowAdd(true);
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
      setShowAdd(false);
      await loadJobs();
    } catch (err) {
      setJobErr((err as Error).message);
    }
  };

  const handleRunJobNow = async (id: number) => {
    setRunningJobId(id);
    try {
      await api.runTracerouteJob(id);
      await loadJobs();
    } finally {
      setRunningJobId(null);
    }
  };

  const handleToggleJob = async (job: TracerouteJob) => {
    await api.updateTraceroute(job.id, { enabled: !job.enabled });
    await loadJobs();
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

  const handleRunManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setOutput('');
    try {
      if (activeTool === 'ping') {
        const res = await api.runPing({ host, mode: pingMode, port, count: 5 });
        if (typeof res.raw === 'string' && res.raw) {
          setOutput(res.raw);
        } else {
          setOutput(JSON.stringify(res, null, 2));
        }
      } else if (activeTool === 'traceroute') {
        const res = await api.runTraceroute({ host });
        setOutput(res.output || 'No output');
      } else {
        const res = await api.runDns({ domain, recordType, resolverIp });
        setOutput(JSON.stringify(res, null, 2));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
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
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.tools.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">{t.tools.subtitle}</p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-900 border border-white/10 p-1 self-start sm:self-auto">
          <button
            onClick={() => setSection('scheduled')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              section === 'scheduled' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {t.tools.scheduledTrace}
          </button>
          <button
            onClick={() => setSection('manual')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              section === 'manual' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            {t.tools.manualTools}
          </button>
        </div>
      </div>

      {section === 'scheduled' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
            >
              <Plus className="w-4 h-4" />
              {t.tools.addTraceroute}
            </button>
          </div>

          {showAdd && (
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
                  onClick={() => setShowAdd(false)}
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
                      onClick={() => openEditForm(job)}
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

      {section === 'manual' && (
        <div className="space-y-4">
          <div className="inline-flex rounded-xl bg-slate-900 border border-white/10 p-1">
            <button
              onClick={() => setActiveTool('ping')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                activeTool === 'ping' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              {t.tools.pingTool}
            </button>
            <button
              onClick={() => setActiveTool('traceroute')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                activeTool === 'traceroute' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              {t.tools.tracerouteTool}
            </button>
            <button
              onClick={() => setActiveTool('dns')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                activeTool === 'dns' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              {t.tools.dnsTool}
            </button>
          </div>

          <form onSubmit={handleRunManual} className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3">
            {activeTool !== 'dns' ? (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  required
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={t.tools.hostOrIp}
                  className="flex-1 rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2 text-sm text-white font-mono"
                />
                {activeTool === 'ping' && (
                  <>
                    <select
                      value={pingMode}
                      onChange={(e) => setPingMode(e.target.value as 'icmp' | 'tcp')}
                      className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
                    >
                      <option value="icmp">ICMP</option>
                      <option value="tcp">TCP</option>
                    </select>
                    {pingMode === 'tcp' && (
                      <input
                        type="number"
                        value={port}
                        onChange={(e) => setPort(Number(e.target.value))}
                        className="w-24 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
                      />
                    )}
                  </>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {loading ? t.common.loading : t.tools.run}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <input
                  required
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder={t.tools.domain}
                  className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2 text-sm text-white font-mono"
                />
                <select
                  value={recordType}
                  onChange={(e) => setRecordType(e.target.value)}
                  className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
                >
                  {['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'].map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </select>
                <input
                  value={resolverIp}
                  onChange={(e) => setResolverIp(e.target.value)}
                  placeholder={t.tools.resolver}
                  className="rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2 text-sm text-white font-mono"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="sm:col-span-4 inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {loading ? t.common.loading : t.tools.run}
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">{error}</div>
            )}

            {output && (
              <pre className="rounded-xl bg-black/70 border border-white/10 p-4 text-xs font-mono text-emerald-300 overflow-x-auto max-h-96 whitespace-pre-wrap">
                {output}
              </pre>
            )}
          </form>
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
