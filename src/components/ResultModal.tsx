import { useEffect, useState } from 'react';
import { ExternalLink, Star, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { FavoriteServer, SpeedtestResult } from '../types';
import { EngineBadge, BufferbloatBadge } from './StatusBadge';

interface ResultModalProps {
  resultId: number | null;
  favorites: FavoriteServer[];
  onFavoritesChange: (next: FavoriteServer[]) => void;
  onClose: () => void;
  onDeleted: (id: number) => void;
  labels: {
    details: string;
    rawJson: string;
    viewOokla: string;
    delete: string;
    close: string;
    confirmDelete: string;
  };
}

function formatBytes(bytes: number | null) {
  if (!bytes) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${(bytes / 1e3).toFixed(0)} KB`;
}

export function ResultModal({ resultId, favorites, onFavoritesChange, onClose, onDeleted, labels }: ResultModalProps) {
  const [item, setItem] = useState<SpeedtestResult | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (!resultId) {
      setItem(null);
      return;
    }
    setShowRaw(false);
    api.getSpeedtest(resultId).then(setItem).catch(() => {});
  }, [resultId]);

  if (!resultId || !item) return null;

  const handleDelete = async () => {
    if (!window.confirm(labels.confirmDelete)) return;
    await api.deleteSpeedtest(item.id);
    onDeleted(item.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div
        className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold text-white">{labels.details}</h3>
              <EngineBadge engine={item.engine} />
              <BufferbloatBadge grade={item.bufferbloat_grade} />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{new Date(item.created_at).toLocaleString()}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">
            <X className="w-5 h-5" />
          </button>
        </div>

        {item.status === 'failed' ? (
          <div className="my-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {item.error_message || 'Unknown error'}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
            <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
              <div className="text-[11px] text-slate-400">Download</div>
              <div className="text-lg font-bold font-mono text-cyan-300">{item.download_mbps ?? '—'}</div>
              <div className="text-[10px] text-slate-500">Mbps · {formatBytes(item.download_bytes)}</div>
            </div>
            <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
              <div className="text-[11px] text-slate-400">Upload</div>
              <div className="text-lg font-bold font-mono text-indigo-300">{item.upload_mbps ?? '—'}</div>
              <div className="text-[10px] text-slate-500">Mbps · {formatBytes(item.upload_bytes)}</div>
            </div>
            <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
              <div className="text-[11px] text-slate-400">Ping / Jitter</div>
              <div className="text-lg font-bold font-mono text-emerald-300">{item.ping_ms ?? '—'}</div>
              <div className="text-[10px] text-slate-500">ms · jitter {item.jitter_ms ?? '—'} ms</div>
            </div>
            <div className="rounded-xl bg-slate-950/60 border border-white/5 p-3">
              <div className="text-[11px] text-slate-400">Packet Loss</div>
              <div className="text-lg font-bold font-mono text-amber-300">
                {item.packet_loss != null ? `${item.packet_loss}%` : '—'}
              </div>
              <div className="text-[10px] text-slate-500">
                {item.duration_ms ? `${(item.duration_ms / 1000).toFixed(1)}s` : ''}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2 text-xs sm:text-sm bg-slate-950/40 rounded-xl p-3.5 border border-white/5">
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Server</span>
            <span className="text-slate-200 text-right">
              {item.server_name || '—'} {item.server_location ? `(${item.server_location})` : ''} {item.server_id ? `#${item.server_id}` : ''}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">ISP</span>
            <span className="text-slate-200">{item.isp || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">External IP</span>
            <span className="text-slate-200 font-mono">{item.external_ip || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-400">Interface</span>
            <span className="text-slate-200 font-mono">{item.interface_name || '—'}</span>
          </div>
          {(item.download_latency_ms != null || item.upload_latency_ms != null) && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Loaded Latency (DL / UL)</span>
              <span className="text-slate-200 font-mono">
                {item.download_latency_ms ?? '—'} ms / {item.upload_latency_ms ?? '—'} ms
              </span>
            </div>
          )}
        </div>

        {item.raw_json && (
          <div className="mt-4">
            <button
              onClick={() => setShowRaw((v) => !v)}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
            >
              {labels.rawJson}
            </button>
            {showRaw && (
              <pre className="mt-2 max-h-52 overflow-auto rounded-xl bg-black/60 p-3 text-[11px] font-mono text-slate-300 border border-white/10">
                {JSON.stringify(JSON.parse(item.raw_json), null, 2)}
              </pre>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 mt-5 pt-4 border-t border-white/10">
          <button
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {labels.delete}
          </button>

          <div className="flex items-center gap-2">
            {item.server_id && (item.engine === 'ookla' || item.engine === 'librespeed') && (() => {
              const eng = item.engine === 'librespeed' ? 'librespeed' : 'ookla';
              const starred = favorites.some((f) => String(f.id) === String(item.server_id) && f.engine === eng);
              return (
                <button
                  type="button"
                  onClick={async () => {
                    if (starred) {
                      const res = await api.removeFavoriteServer(String(item.server_id), eng);
                      onFavoritesChange(res.favorites);
                    } else {
                      const res = await api.addFavoriteServer({
                        id: String(item.server_id),
                        name: item.server_name || `Server #${item.server_id}`,
                        location: item.server_location || '',
                        country: item.server_country || '',
                        engine: eng,
                      });
                      onFavoritesChange(res.favorites);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border ${
                    starred
                      ? 'text-amber-300 bg-amber-500/15 border-amber-500/30'
                      : 'text-slate-300 bg-slate-800 hover:bg-slate-700 border-white/10'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${starred ? 'fill-current' : ''}`} />
                  {starred ? 'Preferito' : 'Salva preferito'}
                </button>
              );
            })()}
            {item.result_url && (
              <a
                href={item.result_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-cyan-300 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {labels.viewOokla}
              </a>
            )}
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              {labels.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
