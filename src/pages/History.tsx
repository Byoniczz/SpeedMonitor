import { useEffect, useState } from 'react';
import { Award, Download, ExternalLink, Layers, Play, Plus, Star, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { BenchmarkBatch, BenchmarkProgress, FavoriteServer, SpeedtestResult } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { BufferbloatBadge, EngineBadge } from '../components/StatusBadge';

interface HistoryProps {
  onOpenResult: (id: number) => void;
  refreshSignal: number;
  favorites: FavoriteServer[];
  benchmarkProgress: BenchmarkProgress | null;
  lang: Lang;
}

interface BenchmarkTargetDraft {
  key: string;
  engine: 'ookla' | 'builtin-http' | 'librespeed';
  serverId?: string;
  serverName: string;
  serverLocation?: string;
}

export function History({ onOpenResult, refreshSignal, favorites, benchmarkProgress, lang }: HistoryProps) {
  const t = translations[lang];
  const [subTab, setSubTab] = useState<'history' | 'benchmark'>('history');

  // Regular History state
  const [items, setItems] = useState<SpeedtestResult[]>([]);
  const [total, setTotal] = useState(0);
  const [engine, setEngine] = useState('all');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);

  // Benchmark state
  const [batches, setBatches] = useState<BenchmarkBatch[]>([]);
  const [activeBench, setActiveBench] = useState<BenchmarkProgress | null>(null);
  const [selectedTargets, setSelectedTargets] = useState<BenchmarkTargetDraft[]>([]);
  const [customId, setCustomId] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [benchErr, setBenchErr] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [res, bRes] = await Promise.all([
        api.listSpeedtests({ limit: 100, engine, status }),
        api.getBenchmarks(),
      ]);
      setItems(res.items);
      setTotal(res.total);
      setBatches(bRes.batches);
      setActiveBench(bRes.active);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [engine, status, refreshSignal]);

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    if (!window.confirm(t.history.confirmDelete)) return;
    await api.deleteSpeedtest(id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    setTotal((n) => Math.max(0, n - 1));
  };

  const toggleFavTarget = (f: FavoriteServer) => {
    const key = `${f.engine}:${f.id}`;
    setSelectedTargets((prev) =>
      prev.some((x) => x.key === key)
        ? prev.filter((x) => x.key !== key)
        : [
            ...prev,
            {
              key,
              engine: f.engine,
              serverId: f.id,
              serverName: f.name,
              serverLocation: f.location,
            },
          ]
    );
  };

  const addCustomTarget = () => {
    const id = customId.trim();
    if (!id) return;
    const key = `ookla:${id}`;
    if (!selectedTargets.some((x) => x.key === key)) {
      setSelectedTargets((prev) => [
        ...prev,
        {
          key,
          engine: 'ookla',
          serverId: id,
          serverName: customLabel.trim() || `Ookla #${id}`,
          serverLocation: '',
        },
      ]);
    }
    setCustomId('');
    setCustomLabel('');
  };

  const toggleHttpEdgeTarget = () => {
    const key = 'builtin-http:cf';
    setSelectedTargets((prev) =>
      prev.some((x) => x.key === key)
        ? prev.filter((x) => x.key !== key)
        : [...prev, { key, engine: 'builtin-http', serverName: 'Cloudflare HTTP Edge', serverLocation: 'Anycast' }]
    );
  };

  const handleStartBenchmark = async () => {
    setBenchErr('');
    if (selectedTargets.length === 0) return;
    try {
      await api.runBenchmark(selectedTargets);
      await load();
    } catch (err) {
      setBenchErr((err as Error).message);
    }
  };

  const handleDeleteBatch = async (id: string) => {
    await api.deleteBenchmark(id);
    setBatches((prev) => prev.filter((b) => b.id !== id));
  };

  const liveBench = benchmarkProgress || activeBench;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.history.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {subTab === 'history'
              ? `${t.history.subtitle} (${total})`
              : lang === 'it'
              ? 'Confronto diretto multi-server (escluso dal grafico storico)'
              : 'Direct multi-server comparison (excluded from historical charts)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-900 border border-white/10 p-1">
            <button
              onClick={() => setSubTab('history')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'history' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.nav.history} ({total})
            </button>
            <button
              onClick={() => setSubTab('benchmark')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                subTab === 'benchmark' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Benchmark ({batches.length})
            </button>
          </div>

          {subTab === 'history' && (
            <>
              <a
                href="/api/speedtests/export?format=csv"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900 border border-white/10 text-slate-200 hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                {t.common.exportCsv}
              </a>
              <a
                href="/api/speedtests/export?format=json"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900 border border-white/10 text-slate-200 hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5 text-indigo-400" />
                {t.common.exportJson}
              </a>
            </>
          )}
        </div>
      </div>

      {/* Sub-tab 1: Regular History */}
      {subTab === 'history' && (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value)}
              className="rounded-xl bg-slate-900 border border-white/10 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="all">{t.history.engine}: {t.common.all}</option>
              <option value="ookla">Ookla CLI</option>
              <option value="librespeed">LibreSpeed</option>
              <option value="iperf3">iperf3</option>
              <option value="builtin-http">HTTP Edge</option>
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="rounded-xl bg-slate-900 border border-white/10 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="all">{t.common.status}: {t.common.all}</option>
              <option value="success">{t.history.success}</option>
              <option value="failed">{t.history.failed}</option>
            </select>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">{t.common.loading}</div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-white/8 bg-slate-900/60 p-10 text-center text-sm text-slate-400">
              {t.common.noData}
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {items.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onOpenResult(item.id)}
                    className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3 active:scale-[0.99] transition-transform"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <EngineBadge engine={item.engine} />
                        <BufferbloatBadge grade={item.bufferbloat_grade} />
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {new Date(item.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    {item.status === 'failed' ? (
                      <div className="text-xs text-rose-300 bg-rose-500/10 rounded-lg px-2.5 py-2 border border-rose-500/20">
                        {item.error_message || t.history.failed}
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-2 text-center">
                        <div>
                          <div className="text-[10px] text-slate-500">Down</div>
                          <div className="text-sm font-mono font-bold text-cyan-300">{item.download_mbps ?? '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Up</div>
                          <div className="text-sm font-mono font-bold text-indigo-300">{item.upload_mbps ?? '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Ping</div>
                          <div className="text-sm font-mono font-bold text-emerald-300">{item.ping_ms ?? '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Loss</div>
                          <div className="text-sm font-mono font-bold text-amber-300">
                            {item.packet_loss != null ? `${item.packet_loss}%` : '—'}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs text-slate-400">
                      <span className="truncate">{item.server_name || '—'}</span>
                      <button onClick={(e) => handleDelete(e, item.id)} className="p-1 text-slate-500 hover:text-rose-400">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block rounded-2xl border border-white/8 bg-slate-900/70 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950/60 text-slate-400 border-b border-white/8">
                      <tr>
                        <th className="px-4 py-3 font-medium">{t.history.date}</th>
                        <th className="px-4 py-3 font-medium">{t.history.engine}</th>
                        <th className="px-4 py-3 font-medium">Download</th>
                        <th className="px-4 py-3 font-medium">Upload</th>
                        <th className="px-4 py-3 font-medium">Ping / BB</th>
                        <th className="px-4 py-3 font-medium">Loss</th>
                        <th className="px-4 py-3 font-medium">Server</th>
                        <th className="px-4 py-3 font-medium text-right">{t.common.actions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {items.map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => onOpenResult(item.id)}
                          className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                        >
                          <td className="px-4 py-3 whitespace-nowrap text-slate-300">
                            <div>{new Date(item.created_at).toLocaleString()}</div>
                            <div className="text-[10px] text-slate-500">
                              {item.trigger_type === 'scheduled' ? t.history.scheduled : t.history.manual}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <EngineBadge engine={item.engine} />
                          </td>
                          {item.status === 'failed' ? (
                            <td colSpan={5} className="px-4 py-3 text-rose-300 truncate max-w-md">
                              {item.error_message || t.history.failed}
                            </td>
                          ) : (
                            <>
                              <td className="px-4 py-3 font-mono font-semibold text-cyan-300 whitespace-nowrap">
                                {item.download_mbps != null ? `${item.download_mbps} Mbps` : '—'}
                              </td>
                              <td className="px-4 py-3 font-mono font-semibold text-indigo-300 whitespace-nowrap">
                                {item.upload_mbps != null ? `${item.upload_mbps} Mbps` : '—'}
                              </td>
                              <td className="px-4 py-3 font-mono text-emerald-300 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <span>{item.ping_ms != null ? `${item.ping_ms} ms` : '—'}</span>
                                  <BufferbloatBadge grade={item.bufferbloat_grade} />
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-amber-300 whitespace-nowrap">
                                {item.packet_loss != null ? `${item.packet_loss}%` : '—'}
                              </td>
                              <td className="px-4 py-3 text-slate-300 truncate max-w-[200px]">
                                {item.server_name || '—'}
                              </td>
                            </>
                          )}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {item.result_url && (
                                <a
                                  href={item.result_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/5"
                                  title="Speedtest.net"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                onClick={(e) => handleDelete(e, item.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                                title={t.common.delete}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Sub-tab 2: Multi-Server Benchmark */}
      {subTab === 'benchmark' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {lang === 'it' ? 'Seleziona server da confrontare' : 'Select servers to compare'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {lang === 'it'
                  ? 'I risultati del benchmark vengono salvati qui per confronto e non alterano i grafici storici.'
                  : 'Benchmark runs are stored separately here and excluded from historical charts.'}
              </p>
            </div>

            {/* Favorites quick pills */}
            <div className="flex flex-wrap gap-2">
              {favorites.map((f) => {
                const key = `${f.engine}:${f.id}`;
                const active = selectedTargets.some((x) => x.key === key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleFavTarget(f)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-slate-950 border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${active ? 'fill-current text-amber-400' : 'text-slate-500'}`} />
                    {f.name} <span className="font-mono text-[10px] opacity-75">#{f.id}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={toggleHttpEdgeTarget}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  selectedTargets.some((x) => x.key === 'builtin-http:cf')
                    ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                    : 'bg-slate-950 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                Cloudflare HTTP Edge
              </button>
            </div>

            {/* Add custom Ookla Server ID */}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder={lang === 'it' ? 'ID Server Ookla (es. 27363)' : 'Ookla Server ID'}
                className="sm:w-48 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white font-mono"
              />
              <input
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder={lang === 'it' ? 'Etichetta opzionale (es. Wind Milano)' : 'Optional label'}
                className="flex-1 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={addCustomTarget}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <Plus className="w-3.5 h-3.5" />
                {lang === 'it' ? 'Aggiungi' : 'Add'}
              </button>
            </div>

            {/* Selected queue + Run button */}
            {selectedTargets.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/8">
                <div className="flex flex-wrap gap-1.5">
                  {selectedTargets.map((tgt) => (
                    <span
                      key={tgt.key}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-xs text-cyan-200"
                    >
                      {tgt.serverName}
                      <button
                        type="button"
                        onClick={() => setSelectedTargets((prev) => prev.filter((x) => x.key !== tgt.key))}
                        className="text-cyan-300/70 hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={Boolean(liveBench)}
                  onClick={handleStartBenchmark}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {liveBench
                    ? `${liveBench.completed}/${liveBench.total}...`
                    : lang === 'it'
                    ? `Avvia Benchmark (${selectedTargets.length})`
                    : `Run Benchmark (${selectedTargets.length})`}
                </button>
              </div>
            )}

            {benchErr && <div className="text-xs text-rose-400">{benchErr}</div>}

            {liveBench && (
              <div className="rounded-xl bg-cyan-950/50 border border-cyan-500/30 p-3 text-xs text-cyan-200 flex items-center justify-between gap-2">
                <span>
                  Testing {liveBench.currentIndex + 1}/{liveBench.total}:{' '}
                  <strong>{liveBench.currentTarget?.serverName || liveBench.currentTarget?.serverId || liveBench.currentTarget?.engine}</strong>{' '}
                  ({liveBench.phase})
                </span>
                <span className="font-mono">
                  {liveBench.downloadMbps ? `↓ ${liveBench.downloadMbps} Mbps` : ''}
                </span>
              </div>
            )}
          </div>

          {/* Benchmark Batches */}
          {batches.map((batch) => {
            const maxDl = Math.max(0, ...batch.results.map((r) => r.download_mbps || 0));
            const minPing = Math.min(Infinity, ...batch.results.filter((r) => r.ping_ms != null).map((r) => r.ping_ms!));

            return (
              <div key={batch.id} className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs text-slate-300 font-medium">
                    {new Date(batch.created_at).toLocaleString()} · {batch.completed_targets}/{batch.total_targets} server
                  </div>
                  <button
                    onClick={() => handleDeleteBatch(batch.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-white/8">
                      <tr>
                        <th className="py-2 pr-3">Server</th>
                        <th className="py-2 pr-3">Download</th>
                        <th className="py-2 pr-3">Upload</th>
                        <th className="py-2 pr-3">Ping</th>
                        <th className="py-2 pr-3">Jitter</th>
                        <th className="py-2 pr-3">Bufferbloat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-mono">
                      {batch.results.map((r) => {
                        const isTopDl = r.download_mbps != null && r.download_mbps === maxDl && maxDl > 0;
                        const isBestPing = r.ping_ms != null && r.ping_ms === minPing;
                        return (
                          <tr key={r.id}>
                            <td className="py-2.5 pr-3 font-sans">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white">{r.server_name || r.engine}</span>
                                <EngineBadge engine={r.engine} />
                              </div>
                              {r.server_location && <div className="text-[10px] text-slate-400">{r.server_location}</div>}
                            </td>
                            {r.status === 'failed' ? (
                              <td colSpan={5} className="py-2.5 text-rose-300 font-sans">
                                {r.error_message || 'Failed'}
                              </td>
                            ) : (
                              <>
                                <td className={`py-2.5 pr-3 font-semibold ${isTopDl ? 'text-emerald-300' : 'text-cyan-300'}`}>
                                  {r.download_mbps ?? '—'} Mbps {isTopDl && <Award className="w-3 h-3 inline ml-0.5 text-amber-400" />}
                                </td>
                                <td className="py-2.5 pr-3 text-indigo-300">{r.upload_mbps ?? '—'} Mbps</td>
                                <td className={`py-2.5 pr-3 ${isBestPing ? 'text-emerald-300 font-semibold' : 'text-slate-200'}`}>
                                  {r.ping_ms ?? '—'} ms
                                </td>
                                <td className="py-2.5 pr-3 text-slate-400">{r.jitter_ms != null ? `${r.jitter_ms} ms` : '—'}</td>
                                <td className="py-2.5 pr-3">
                                  <BufferbloatBadge grade={r.bufferbloat_grade} />
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
