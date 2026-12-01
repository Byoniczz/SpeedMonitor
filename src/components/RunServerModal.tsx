import { useEffect, useState } from 'react';
import { MapPin, Play, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { EngineId, FavoriteServer, OoklaServer } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';

interface RunServerModalProps {
  open: boolean;
  onClose: () => void;
  defaultEngine: EngineId;
  defaultServerId: string;
  favorites: FavoriteServer[];
  onFavoritesChange: (next: FavoriteServer[]) => void;
  onRun: (engine: EngineId, serverId?: string) => void;
  lang: Lang;
}

export function RunServerModal({
  open,
  onClose,
  defaultEngine,
  defaultServerId,
  favorites,
  onFavoritesChange,
  onRun,
  lang,
}: RunServerModalProps) {
  const t = translations[lang];
  const [engine, setEngine] = useState<EngineId>(defaultEngine);
  const [manualId, setManualId] = useState(defaultServerId);
  const [manualLabel, setManualLabel] = useState('');
  const [tab, setTab] = useState<'favorites' | 'search'>('favorites');
  const [cityQuery, setCityQuery] = useState('');
  const [servers, setServers] = useState<OoklaServer[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchErr, setSearchErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setEngine(defaultEngine);
    setManualId(defaultServerId);
    setTab(favorites.length > 0 ? 'favorites' : 'search');
  }, [open, defaultEngine, defaultServerId, favorites.length]);

  useEffect(() => {
    if (open && tab === 'search' && servers.length === 0 && engine === 'ookla') {
      loadServers('');
    }
  }, [open, tab, engine]);

  if (!open) return null;

  const loadServers = async (q: string) => {
    setLoading(true);
    setSearchErr('');
    try {
      const res = await api.getOoklaServers(q);
      setServers(res.servers);
    } catch (err) {
      setSearchErr((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const isFav = (id: string | number) =>
    favorites.some((f) => String(f.id) === String(id) && f.engine === (engine === 'librespeed' ? 'librespeed' : 'ookla'));

  const toggleFavServer = async (srv: { id: string | number; name: string; location: string; country?: string }) => {
    const sid = String(srv.id);
    const eng = engine === 'librespeed' ? 'librespeed' : 'ookla';
    if (isFav(sid)) {
      const res = await api.removeFavoriteServer(sid, eng);
      onFavoritesChange(res.favorites);
    } else {
      const res = await api.addFavoriteServer({
        id: sid,
        name: srv.name,
        location: srv.location,
        country: srv.country || '',
        engine: eng,
      });
      onFavoritesChange(res.favorites);
    }
  };

  const handleSaveManualFavorite = async () => {
    const clean = manualId.trim();
    if (!clean) return;
    const res = await api.addFavoriteServer({
      id: clean,
      name: manualLabel.trim() || `Server #${clean}`,
      location: '',
      country: '',
      engine: engine === 'librespeed' ? 'librespeed' : 'ookla',
    });
    onFavoritesChange(res.favorites);
    setManualLabel('');
    setTab('favorites');
  };

  const launch = (sid?: string) => {
    onClose();
    onRun(engine, sid);
  };

  const filteredFavorites = favorites.filter((f) => f.engine === (engine === 'librespeed' ? 'librespeed' : 'ookla'));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="text-base font-bold text-white">
              {lang === 'it' ? 'Avvia Speedtest Manuale' : 'Manual Speedtest'}
            </h3>
            <p className="text-xs text-slate-400">
              {lang === 'it' ? 'Scegli dai preferiti, cerca per città o inserisci ID' : 'Pick a favorite, search by city/nearby, or enter ID'}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Engine pills */}
          <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-950 border border-white/10 p-1">
            {(
              [
                ['ookla', 'Ookla'],
                ['builtin-http', 'HTTP'],
                ['librespeed', 'LibreSpeed'],
                ['iperf3', 'iperf3'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setEngine(id)}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  engine === id ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(engine === 'ookla' || engine === 'librespeed') && (
            <>
              {/* Quick Auto + Manual ID */}
              <div className="rounded-xl bg-slate-950/70 border border-white/8 p-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={manualId}
                    onChange={(e) => setManualId(e.target.value)}
                    placeholder={t.settings.serverIdPlaceholder}
                    className="flex-1 rounded-xl bg-slate-900 border border-white/10 px-3 py-2 text-xs text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => launch(manualId.trim() || undefined)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 hover:from-cyan-300 hover:to-indigo-400"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {manualId.trim()
                      ? `${lang === 'it' ? 'Avvia #' : 'Run #'}${manualId.trim()}`
                      : lang === 'it'
                      ? 'Avvia Auto'
                      : 'Run Auto'}
                  </button>
                </div>

                {manualId.trim() && !isFav(manualId.trim()) && (
                  <div className="flex items-center gap-2">
                    <input
                      value={manualLabel}
                      onChange={(e) => setManualLabel(e.target.value)}
                      placeholder={lang === 'it' ? 'Nome etichetta (opzionale, es. TIM Milano)' : 'Label (optional)'}
                      className="flex-1 rounded-lg bg-slate-900 border border-white/10 px-2.5 py-1.5 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={handleSaveManualFavorite}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25"
                    >
                      <Plus className="w-3 h-3" />
                      {lang === 'it' ? 'Salva nei preferiti' : 'Save favorite'}
                    </button>
                  </div>
                )}
              </div>

              {/* Sub-tabs: Favorites vs Search City / Nearby */}
              <div className="flex items-center gap-2 border-b border-white/8 pb-2">
                <button
                  type="button"
                  onClick={() => setTab('favorites')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium ${
                    tab === 'favorites'
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  {lang === 'it' ? `Preferiti (${filteredFavorites.length})` : `Favorites (${filteredFavorites.length})`}
                </button>
                {engine === 'ookla' && (
                  <button
                    type="button"
                    onClick={() => setTab('search')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium ${
                      tab === 'search'
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    {lang === 'it' ? 'Cerca per città / Vicini' : 'Search City / Nearby'}
                  </button>
                )}
              </div>

              {tab === 'favorites' && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {filteredFavorites.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      {lang === 'it'
                        ? 'Nessun server preferito salvato. Cercane uno per città o tra i vicini e clicca la stellina ★.'
                        : 'No favorite servers yet. Search by city or nearby and tap the star ★.'}
                    </div>
                  ) : (
                    filteredFavorites.map((f) => (
                      <div
                        key={`${f.engine}-${f.id}`}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-white/8 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white truncate">{f.name}</span>
                            <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 px-1.5 py-0.5 rounded">
                              #{f.id}
                            </span>
                          </div>
                          {(f.location || f.country) && (
                            <div className="text-[11px] text-slate-400 truncate">
                              {[f.location, f.country].filter(Boolean).join(', ')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => api.removeFavoriteServer(f.id, f.engine).then((r) => onFavoritesChange(r.favorites))}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                            title={t.common.delete}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => launch(f.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            {lang === 'it' ? 'Avvia' : 'Run'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'search' && engine === 'ookla' && (
                <div className="space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      loadServers(cityQuery);
                    }}
                    className="flex gap-2"
                  >
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={cityQuery}
                        onChange={(e) => setCityQuery(e.target.value)}
                        placeholder={lang === 'it' ? 'Città o ISP (es. Milano, Roma, Wind...)' : 'City or ISP (e.g. Milan, London...)'}
                        className="w-full rounded-xl bg-slate-950 border border-white/10 pl-8 pr-3 py-2 text-xs text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/30"
                    >
                      {lang === 'it' ? 'Cerca' : 'Search'}
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setCityQuery('');
                        loadServers('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 text-slate-200 hover:bg-slate-700"
                      title={lang === 'it' ? 'Server più vicini' : 'Nearby servers'}
                    >
                      <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                      {lang === 'it' ? 'Vicini' : 'Nearby'}
                    </button>
                  </form>

                  {searchErr && <div className="text-xs text-rose-400">{searchErr}</div>}

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {loading ? (
                      <div className="py-8 text-center text-xs text-slate-400">{t.common.loading}</div>
                    ) : servers.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">{t.common.noData}</div>
                    ) : (
                      servers.map((s) => {
                        const starred = isFav(s.id);
                        return (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-white/8 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-white truncate">{s.name}</span>
                                <span className="text-[10px] font-mono text-slate-400">#{s.id}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {[s.location, s.country].filter(Boolean).join(', ')}
                                {s.distance != null ? ` · ${s.distance} km` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleFavServer(s)}
                                className={`p-1.5 rounded-lg transition-colors ${
                                  starred ? 'text-amber-400 bg-amber-500/15' : 'text-slate-500 hover:text-amber-300 hover:bg-white/5'
                                }`}
                                title={starred ? 'Remove favorite' : 'Add favorite'}
                              >
                                <Star className={`w-4 h-4 ${starred ? 'fill-current' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => launch(String(s.id))}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                {lang === 'it' ? 'Avvia' : 'Run'}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {(engine === 'builtin-http' || engine === 'iperf3') && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => launch()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950"
              >
                <Play className="w-4 h-4 fill-current" />
                {t.common.runTest}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
