import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Clock, Cpu, Save, Send, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import type { AppSettings, Capabilities, EngineId, OoklaServer } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';

const CRON_PRESETS = [
  { label: '15m', cron: '*/15 * * * *' },
  { label: '30m', cron: '*/30 * * * *' },
  { label: '1h', cron: '0 * * * *' },
  { label: '3h', cron: '0 */3 * * *' },
  { label: '6h', cron: '0 */6 * * *' },
  { label: '12h', cron: '0 */12 * * *' },
  { label: '24h', cron: '0 4 * * *' },
];

export function Settings({
  lang,
  onSaved,
}: {
  lang: Lang;
  onSaved: (settings: AppSettings, nextRun: string | null) => void;
}) {
  const t = translations[lang];
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [ooklaServers, setOoklaServers] = useState<OoklaServer[]>([]);
  const [loadingServers, setLoadingServers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [testNotifStatus, setTestNotifStatus] = useState<string>('');
  const [logs, setLogs] = useState<Array<{ id: number; created_at: string; channel: string; event: string; status: string; error_message?: string }>>([]);

  useEffect(() => {
    api.getSettings().then((r) => setSettings(r.settings)).catch(() => {});
    api.getCapabilities().then(setCaps).catch(() => {});
    api.getNotificationLogs().then((r) => setLogs(r.logs)).catch(() => {});
  }, []);

  if (!settings) {
    return <div className="py-12 text-center text-sm text-slate-400">{t.common.loading}</div>;
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      onSaved(res.settings, res.nextRun);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleFetchOoklaServers = async () => {
    setLoadingServers(true);
    try {
      const res = await api.getOoklaServers();
      setOoklaServers(res.servers);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setLoadingServers(false);
    }
  };

  const handleTestNotification = async () => {
    setTestNotifStatus('Sending...');
    await api.updateSettings(settings);
    const res = await api.testNotifications();
    if (res.results.length === 0) {
      setTestNotifStatus('No notification channel configured');
    } else {
      setTestNotifStatus(res.results.map((r) => `${r.channel}: ${r.ok ? 'OK' : r.error}`).join(' · '));
    }
    api.getNotificationLogs().then((r) => setLogs(r.logs)).catch(() => {});
  };

  const engineOptions: Array<{ id: EngineId; title: string; badge: string }> = [
    { id: 'ookla', title: t.settings.officialOokla, badge: caps?.engines.ookla.official ? t.settings.installed : t.settings.notInstalled },
    { id: 'builtin-http', title: 'Cloudflare HTTP Edge (Built-in)', badge: t.settings.installed },
    { id: 'librespeed', title: 'LibreSpeed CLI', badge: caps?.engines.librespeed.installed ? t.settings.installed : t.settings.notInstalled },
    { id: 'iperf3', title: 'iperf3 (LAN / VPS)', badge: caps?.engines.iperf3.installed ? t.settings.installed : t.settings.notInstalled },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">{t.settings.title}</h1>
          <p className="text-xs sm:text-sm text-slate-400">{t.settings.subtitle}</p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 hover:from-cyan-300 hover:to-indigo-400 self-start sm:self-auto"
        >
          {savedFlag ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {savedFlag ? t.common.saved : t.common.save}
        </button>
      </div>

      {/* Engines */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">{t.settings.enginesSection}</h2>
        </div>
        <p className="text-xs text-slate-400">{t.settings.enginesDesc}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {engineOptions.map((opt) => {
            const selected = settings.engine === opt.id;
            const isOk = opt.badge === t.settings.installed;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSettings({ ...settings, engine: opt.id })}
                className={`text-left rounded-xl border p-3.5 transition-all ${
                  selected ? 'border-cyan-400/60 bg-cyan-500/10' : 'border-white/8 bg-slate-950/50 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{opt.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                      isOk ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {opt.badge}
                  </span>
                </div>
                {opt.id === 'ookla' && caps?.engines.ookla.version && (
                  <div className="text-[11px] font-mono text-slate-400 mt-1 truncate">{caps.engines.ookla.version}</div>
                )}
              </button>
            );
          })}
        </div>

        {settings.engine === 'ookla' && (
          <div className="pt-2 space-y-2">
            <label className="block text-xs text-slate-300 font-medium">{t.settings.ooklaServer}</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={settings.ooklaServerId}
                onChange={(e) => setSettings({ ...settings, ooklaServerId: e.target.value })}
                placeholder={t.settings.autoServer}
                className="flex-1 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
              <button
                type="button"
                onClick={handleFetchOoklaServers}
                disabled={loadingServers || !caps?.engines.ookla.installed}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              >
                {loadingServers ? t.common.loading : t.settings.fetchServers}
              </button>
            </div>
            {ooklaServers.length > 0 && (
              <select
                value={settings.ooklaServerId}
                onChange={(e) => setSettings({ ...settings, ooklaServerId: e.target.value })}
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs text-slate-200"
              >
                <option value="">{t.settings.autoServer}</option>
                {ooklaServers.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    #{s.id} — {s.name} ({s.location}, {s.country})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {settings.engine === 'iperf3' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">{t.settings.iperfHost}</label>
              <input
                value={settings.iperf3Host}
                onChange={(e) => setSettings({ ...settings, iperf3Host: e.target.value })}
                placeholder="192.168.1.10"
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">{t.settings.iperfPort}</label>
              <input
                type="number"
                value={settings.iperf3Port}
                onChange={(e) => setSettings({ ...settings, iperf3Port: Number(e.target.value) })}
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            </div>
          </div>
        )}
      </section>

      {/* Schedule & Retention */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white">{t.settings.scheduleSection}</h2>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-300">
            <input
              type="checkbox"
              checked={settings.scheduleEnabled}
              onChange={(e) => setSettings({ ...settings, scheduleEnabled: e.target.checked })}
              className="accent-cyan-400 w-4 h-4"
            />
            {t.settings.enableSchedule}
          </label>
        </div>

        <div>
          <div className="text-xs text-slate-400 mb-2">{t.settings.presetInterval}</div>
          <div className="flex flex-wrap gap-2">
            {CRON_PRESETS.map((p) => (
              <button
                key={p.cron}
                type="button"
                onClick={() => setSettings({ ...settings, scheduleCron: p.cron })}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                  settings.scheduleCron === p.cron
                    ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                    : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">{t.settings.cronExpr}</label>
            <input
              value={settings.scheduleCron}
              onChange={(e) => setSettings({ ...settings, scheduleCron: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">{t.settings.retentionDays}</label>
            <input
              type="number"
              min={7}
              max={3650}
              value={settings.retentionDays}
              onChange={(e) => setSettings({ ...settings, retentionDays: Number(e.target.value) })}
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
        </div>
      </section>

      {/* Thresholds */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-semibold text-white">{t.settings.thresholdsSection}</h2>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-300">
            <input
              type="checkbox"
              checked={settings.thresholds.enabled}
              onChange={(e) =>
                setSettings({ ...settings, thresholds: { ...settings.thresholds, enabled: e.target.checked } })
              }
              className="accent-amber-400 w-4 h-4"
            />
            {t.settings.enableThresholds}
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">{t.settings.minDown}</label>
            <input
              type="number"
              value={settings.thresholds.minDownloadMbps}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  thresholds: { ...settings.thresholds, minDownloadMbps: Number(e.target.value) },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">{t.settings.minUp}</label>
            <input
              type="number"
              value={settings.thresholds.minUploadMbps}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  thresholds: { ...settings.thresholds, minUploadMbps: Number(e.target.value) },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">{t.settings.maxPing}</label>
            <input
              type="number"
              value={settings.thresholds.maxPingMs}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  thresholds: { ...settings.thresholds, maxPingMs: Number(e.target.value) },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">{t.settings.maxLoss}</label>
            <input
              type="number"
              step="0.5"
              value={settings.thresholds.maxPacketLoss}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  thresholds: { ...settings.thresholds, maxPacketLoss: Number(e.target.value) },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
        </div>
      </section>

      {/* Notifications */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">{t.settings.notificationsSection}</h2>
          </div>
          <button
            type="button"
            onClick={handleTestNotification}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10"
          >
            <Send className="w-3.5 h-3.5 text-cyan-400" />
            {t.settings.testNotification}
          </button>
        </div>

        {testNotifStatus && <div className="text-xs text-cyan-300 font-mono">{testNotifStatus}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <input
            placeholder="Discord Webhook URL"
            value={settings.notifications.discordWebhook}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, discordWebhook: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Slack Webhook URL"
            value={settings.notifications.slackWebhook}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, slackWebhook: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Telegram Bot Token"
            value={settings.notifications.telegramBotToken}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, telegramBotToken: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Telegram Chat ID"
            value={settings.notifications.telegramChatId}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, telegramChatId: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="ntfy URL (e.g. https://ntfy.sh)"
            value={settings.notifications.ntfyUrl}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, ntfyUrl: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="ntfy Topic"
            value={settings.notifications.ntfyTopic}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, ntfyTopic: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Gotify URL"
            value={settings.notifications.gotifyUrl}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, gotifyUrl: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Gotify App Token"
            value={settings.notifications.gotifyToken}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, gotifyToken: e.target.value },
              })
            }
            className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
          <input
            placeholder="Generic JSON Webhook URL"
            value={settings.notifications.customWebhook}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, customWebhook: e.target.value },
              })
            }
            className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs text-slate-300">
          {[
            ['notifyOnThreshold', t.settings.notifyOnThreshold],
            ['notifyOnFailure', t.settings.notifyOnFailure],
            ['notifyOnMonitorDown', t.settings.notifyOnMonitor],
            ['notifyOnSuccess', t.settings.notifyOnSuccess],
          ].map(([key, label]) => (
            <label key={key} className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.notifications[key as keyof typeof settings.notifications])}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notifications: { ...settings.notifications, [key]: e.target.checked },
                  })
                }
                className="accent-cyan-400 w-4 h-4"
              />
              {label}
            </label>
          ))}
        </div>

        {logs.length > 0 && (
          <div className="pt-3 border-t border-white/8">
            <div className="text-xs font-medium text-slate-300 mb-2">{t.settings.recentLogs}</div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px]">
              {logs.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 text-slate-400">
                  <span className="truncate">
                    <span className="font-mono text-slate-300">[{l.channel}]</span> {l.event}
                  </span>
                  <span className={l.status === 'sent' ? 'text-emerald-400' : 'text-rose-400'}>
                    {l.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
