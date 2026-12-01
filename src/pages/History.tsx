import { useEffect, useState } from 'react';
import { Download, ExternalLink, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { SpeedtestResult } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { EngineBadge } from '../components/StatusBadge';

interface HistoryProps {
  onOpenResult: (id: number) => void;
  refreshSignal: number;
  lang: Lang;
}

export function History({ onOpenResult, refreshSignal, lang }: HistoryProps) {
  const t = translations[lang];
  const [items, setItems] = useState<SpeedtestResult[]>([]);
  const [total, setTotal] = useState(0);
  const [engine, setEngine] = useState('all');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listSpeedtests({ limit: 100, engine, status });
      setItems(res.items);
      setTotal(res.total);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.history.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {t.history.subtitle} ({total})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </div>

      {/* Filters */}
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
          {/* Mobile Cards */}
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
                    <span className="text-[11px] text-slate-400">
                      {item.trigger_type === 'scheduled' ? t.history.scheduled : t.history.manual}
                    </span>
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

          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl border border-white/8 bg-slate-900/70 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/60 text-slate-400 border-b border-white/8">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t.history.date}</th>
                    <th className="px-4 py-3 font-medium">{t.history.engine}</th>
                    <th className="px-4 py-3 font-medium">Download</th>
                    <th className="px-4 py-3 font-medium">Upload</th>
                    <th className="px-4 py-3 font-medium">Ping / Jitter</th>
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
                            {item.ping_ms != null ? `${item.ping_ms} ms` : '—'}
                            <span className="text-slate-500 ml-1">
                              {item.jitter_ms != null ? `(±${item.jitter_ms})` : ''}
                            </span>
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
    </div>
  );
}
