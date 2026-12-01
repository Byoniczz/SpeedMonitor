import { useState, type ReactNode } from 'react';
import {
  Activity,
  ChevronDown,
  Clock,
  Gauge,
  History,
  LayoutDashboard,
  LogOut,
  Play,
  Settings,
  Terminal,
} from 'lucide-react';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import type { EngineId } from '../types';

export type TabId = 'dashboard' | 'history' | 'monitors' | 'tools' | 'settings';

interface LayoutProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  lang: Lang;
  onToggleLang: () => void;
  isRunning: boolean;
  onRunTest: (engine?: EngineId, serverId?: string) => void;
  defaultEngine?: EngineId;
  defaultServerId?: string;
  nextRun: string | null;
  authRequired: boolean;
  onLogout: () => void;
  children: ReactNode;
}

export function Layout({
  activeTab,
  onTabChange,
  lang,
  onToggleLang,
  isRunning,
  onRunTest,
  defaultEngine = 'ookla',
  defaultServerId = '',
  nextRun,
  authRequired,
  onLogout,
  children,
}: LayoutProps) {
  const t = translations[lang];
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [quickEngine, setQuickEngine] = useState<EngineId>(defaultEngine);
  const [quickServerId, setQuickServerId] = useState(defaultServerId);

  const navItems: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'history', label: t.nav.history, icon: History },
    { id: 'monitors', label: t.nav.monitors, icon: Activity },
    { id: 'tools', label: t.nav.tools, icon: Terminal },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/8 bg-[#0b1120]/95 backdrop-blur-xl">
        <div className="flex items-center gap-3 px-5 h-16 border-b border-white/8">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Gauge className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <div className="font-bold tracking-tight text-white leading-none">SpeedMonitor</div>
            <div className="text-[11px] text-cyan-400/90 mt-0.5">LXC Telemetry</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500/15 to-indigo-500/10 text-cyan-300 border border-cyan-500/25 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/8 space-y-3">
          {nextRun && (
            <div className="rounded-xl bg-slate-900/80 border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                {t.common.nextRun}
              </div>
              <div className="text-xs font-mono text-slate-200 mt-1">
                {new Date(nextRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              onClick={onToggleLang}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-white/10"
            >
              {lang === 'it' ? '🇮🇹 IT' : '🇬🇧 EN'}
            </button>
            {authRequired && (
              <button
                onClick={onLogout}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                title={t.auth.logout}
              >
                <LogOut className="w-3.5 h-3.5" />
                {t.auth.logout}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-6">
        {/* Top Bar (Mobile & Desktop) */}
        <header className="sticky top-0 z-30 h-16 border-b border-white/8 bg-[#090d16]/85 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center">
              <Gauge className="w-4 h-4 text-slate-950" />
            </div>
            <span className="font-bold text-white tracking-tight">SpeedMonitor</span>
          </div>

          <div className="hidden lg:block text-xs text-slate-400">
            {navItems.find((n) => n.id === activeTab)?.label}
          </div>

          <div className="relative flex items-center gap-2">
            <button
              onClick={onToggleLang}
              className="lg:hidden px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-800/90 text-slate-300 border border-white/10"
            >
              {lang.toUpperCase()}
            </button>
            <div className="inline-flex items-stretch rounded-xl shadow-lg shadow-cyan-500/20">
              <button
                onClick={() => onRunTest()}
                disabled={isRunning}
                className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-l-xl text-xs sm:text-sm font-semibold transition-all ${
                  isRunning
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/30 cursor-not-allowed'
                    : 'bg-gradient-to-r from-cyan-400 to-indigo-500 hover:from-cyan-300 hover:to-indigo-400 text-slate-950 active:scale-95'
                }`}
              >
                <Play className={`w-3.5 h-3.5 ${isRunning ? 'animate-pulse' : 'fill-current'}`} />
                <span>{isRunning ? t.common.running : t.common.runTest}</span>
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  setQuickEngine(defaultEngine);
                  setQuickServerId(defaultServerId);
                  setQuickMenuOpen((v) => !v);
                }}
                title="Opzioni test manuale (Motore / Server ID)"
                className={`px-2 rounded-r-xl border-l border-slate-950/20 transition-colors ${
                  isRunning
                    ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    : 'bg-indigo-500 hover:bg-indigo-400 text-slate-950'
                }`}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            {quickMenuOpen && !isRunning && (
              <div className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-white/15 bg-slate-900/95 backdrop-blur-xl p-4 shadow-2xl space-y-3">
                <div className="text-xs font-semibold text-white">
                  {lang === 'it' ? 'Avvio personalizzato (opzionale)' : 'Custom Run (optional)'}
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">{t.history.engine}</label>
                  <select
                    value={quickEngine}
                    onChange={(e) => setQuickEngine(e.target.value as EngineId)}
                    className="w-full rounded-xl bg-slate-950 border border-white/10 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="ookla">Ookla CLI</option>
                    <option value="builtin-http">HTTP Edge</option>
                    <option value="librespeed">LibreSpeed</option>
                    <option value="iperf3">iperf3</option>
                  </select>
                </div>
                {(quickEngine === 'ookla' || quickEngine === 'librespeed') && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Server ID (opzionale)</label>
                    <input
                      value={quickServerId}
                      onChange={(e) => setQuickServerId(e.target.value)}
                      placeholder={t.settings.serverIdPlaceholder}
                      className="w-full rounded-xl bg-slate-950 border border-white/10 px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setQuickMenuOpen(false)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                  >
                    {t.common.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onRunTest(quickEngine, quickServerId.trim() || undefined);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400 text-slate-950 hover:bg-cyan-300"
                  >
                    {t.common.runTest}
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#0b1120]/95 backdrop-blur-xl safe-pb">
        <div className="grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`flex flex-col items-center justify-center py-2 px-1 gap-1 text-[10px] font-medium transition-colors ${
                  active ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'scale-110 transition-transform' : ''}`} />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
