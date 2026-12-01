import { useCallback, useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from './api';
import type { BenchmarkProgress, Capabilities, DashboardData, FavoriteServer, RunProgress } from './types';
import type { Lang } from './i18n';
import { translations } from './i18n';
import { Layout, type TabId } from './components/Layout';
import { ResultModal } from './components/ResultModal';
import { RunServerModal } from './components/RunServerModal';
import { Dashboard } from './pages/Dashboard';
import { History } from './pages/History';
import { Monitors } from './pages/Monitors';
import { Tools } from './pages/Tools';
import { Settings } from './pages/Settings';

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(true);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState<TabId>('dashboard');
  const [lang, setLang] = useState<Lang>('it');
  const [range, setRange] = useState('7d');
  const [engineFilter, setEngineFilter] = useState('all');

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [defaultServerId, setDefaultServerId] = useState('');
  const [favoriteServers, setFavoriteServers] = useState<FavoriteServer[]>([]);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [liveRun, setLiveRun] = useState<RunProgress | null>(null);
  const [benchmarkProgress, setBenchmarkProgress] = useState<BenchmarkProgress | null>(null);
  const [selectedResultId, setSelectedResultId] = useState<number | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await api.getDashboard(range, engineFilter);
      setDashboard(data);
      setLiveRun(data.currentRun);
    } catch {
      // ignore if unauth
    }
  }, [range, engineFilter]);

  useEffect(() => {
    api
      .getAuthStatus()
      .then((res) => {
        setAuthRequired(res.authRequired);
        setAuthenticated(res.authenticated);
        setAuthChecked(true);
      })
      .catch(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!authChecked || !authenticated) return;
    loadDashboard();
    api.getCapabilities().then(setCapabilities).catch(() => {});
    api
      .getSettings()
      .then((res) => {
        if (res.settings.language === 'en' || res.settings.language === 'it') {
          setLang(res.settings.language);
        }
        setDefaultServerId(res.settings.ooklaServerId || '');
        setFavoriteServers(res.settings.favoriteServers || []);
      })
      .catch(() => {});
  }, [authChecked, authenticated, loadDashboard]);

  // SSE real-time stream
  useEffect(() => {
    if (!authChecked || !authenticated) return;
    const es = new EventSource('/api/events');

    es.addEventListener('speedtest:start', (e) => {
      setLiveRun(JSON.parse((e as MessageEvent).data));
    });
    es.addEventListener('speedtest:progress', (e) => {
      setLiveRun(JSON.parse((e as MessageEvent).data));
    });
    es.addEventListener('speedtest:complete', () => {
      setLiveRun(null);
      setRefreshSignal((n) => n + 1);
      loadDashboard();
    });
    es.addEventListener('monitor:sample', () => {
      setRefreshSignal((n) => n + 1);
      loadDashboard();
    });
    es.addEventListener('traceroute:complete', () => {
      setRefreshSignal((n) => n + 1);
    });
    es.addEventListener('dns_monitor:sample', () => {
      setRefreshSignal((n) => n + 1);
    });
    es.addEventListener('outage:update', () => {
      setRefreshSignal((n) => n + 1);
      loadDashboard();
    });
    es.addEventListener('ip:changed', () => {
      setRefreshSignal((n) => n + 1);
      loadDashboard();
    });
    es.addEventListener('benchmark:start', (e) => {
      setBenchmarkProgress(JSON.parse((e as MessageEvent).data));
    });
    es.addEventListener('benchmark:progress', (e) => {
      setBenchmarkProgress(JSON.parse((e as MessageEvent).data));
    });
    es.addEventListener('benchmark:complete', () => {
      setBenchmarkProgress(null);
      setRefreshSignal((n) => n + 1);
    });

    return () => es.close();
  }, [authChecked, authenticated, loadDashboard]);

  const handleRunTest = async (engineOverride?: string, serverIdOverride?: string) => {
    try {
      await api.runSpeedtest(engineOverride, serverIdOverride);
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleToggleLang = async () => {
    const next: Lang = lang === 'it' ? 'en' : 'it';
    setLang(next);
    api.updateSettings({ language: next }).catch(() => {});
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      await api.login(password);
      setAuthenticated(true);
      setPassword('');
    } catch {
      setAuthError(translations[lang].auth.invalid);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setAuthenticated(false);
  };

  if (!authChecked) {
    return <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-400 text-sm">Loading...</div>;
  }

  if (authRequired && !authenticated) {
    const t = translations[lang];
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center p-4">
        <form onSubmit={handleLogin} className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900/90 p-6 space-y-4 shadow-2xl">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <div className="text-center">
            <h1 className="text-lg font-bold text-white">{t.auth.title}</h1>
            <p className="text-xs text-slate-400 mt-1">{t.auth.subtitle}</p>
          </div>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.auth.fieldLabel}
            className="w-full rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2.5 text-sm text-white"
          />
          {authError && <div className="text-xs text-rose-400 text-center">{authError}</div>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950"
          >
            {t.auth.login}
          </button>
        </form>
      </div>
    );
  }

  const t = translations[lang];
  const isRunning = Boolean(liveRun || dashboard?.currentRun);

  return (
    <Layout
      activeTab={tab}
      onTabChange={setTab}
      lang={lang}
      onToggleLang={handleToggleLang}
      isRunning={isRunning}
      onRunTest={() => handleRunTest()}
      onOpenCustomRun={() => setRunModalOpen(true)}
      nextRun={dashboard?.nextRun || null}
      authRequired={authRequired}
      onLogout={handleLogout}
    >
      {tab === 'dashboard' && (
        <Dashboard
          data={dashboard}
          capabilities={capabilities}
          liveRun={liveRun}
          range={range}
          onRangeChange={setRange}
          engineFilter={engineFilter}
          onEngineFilterChange={setEngineFilter}
          onRunWithEngine={(eng) => handleRunTest(eng)}
          onOpenResult={setSelectedResultId}
          onOpenMonitors={() => setTab('monitors')}
          lang={lang}
        />
      )}

      {tab === 'history' && (
        <History
          onOpenResult={setSelectedResultId}
          refreshSignal={refreshSignal}
          favorites={favoriteServers}
          benchmarkProgress={benchmarkProgress}
          lang={lang}
        />
      )}

      {tab === 'monitors' && <Monitors lang={lang} refreshSignal={refreshSignal} />}

      {tab === 'tools' && <Tools lang={lang} />}

      {tab === 'settings' && (
        <Settings
          lang={lang}
          onSaved={(s, _next) => {
            setDefaultServerId(s.ooklaServerId || '');
            setFavoriteServers(s.favoriteServers || []);
            loadDashboard();
          }}
        />
      )}

      <RunServerModal
        open={runModalOpen}
        onClose={() => setRunModalOpen(false)}
        defaultEngine={dashboard?.activeEngine || 'ookla'}
        defaultServerId={defaultServerId}
        favorites={favoriteServers}
        onFavoritesChange={setFavoriteServers}
        onRun={(eng, sid) => handleRunTest(eng, sid)}
        lang={lang}
      />

      <ResultModal
        resultId={selectedResultId}
        favorites={favoriteServers}
        onFavoritesChange={setFavoriteServers}
        onClose={() => setSelectedResultId(null)}
        onDeleted={() => {
          setRefreshSignal((n) => n + 1);
          loadDashboard();
        }}
        labels={{
          details: t.history.details,
          rawJson: t.history.rawJson,
          viewOokla: t.dashboard.viewOokla,
          delete: t.common.delete,
          close: t.common.close,
          confirmDelete: t.history.confirmDelete,
        }}
      />
    </Layout>
  );
}

export default App;
