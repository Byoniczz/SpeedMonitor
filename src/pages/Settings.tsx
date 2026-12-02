import { useEffect, useState } from 'react';
import { Activity, Bell, CheckCircle2, Clock, Cpu, Gauge, Home, Mail, MapPin, Save, Search, Send, ShieldAlert, Star } from 'lucide-react';
import { api } from '../api';
import type { AppSettings, Capabilities, ChannelRule, EngineId, HeartbeatStatus, NotificationEventKey, NotificationSettings, OoklaServer } from '../types';
import type { Lang } from '../i18n';
import { translations } from '../i18n';
import { ScheduleBuilder } from '../components/ScheduleBuilder';

function fnv1aHex(str: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function describeServiceUrl(raw: string): { badge: string; label: string } {
  try {
    const u = new URL(raw);
    const proto = u.protocol.replace(/:$/, '').toUpperCase();
    if (proto === 'TELEGRAM') {
      const chats = u.searchParams.get('chats') || u.searchParams.get('channels') || (u.hostname !== 'telegram' ? u.hostname : '');
      return { badge: 'TELEGRAM', label: chats ? `Chat: ${chats}` : 'telegram://•••' };
    }
    if (proto === 'SMTP' || proto === 'SMTPS') {
      const to = u.searchParams.get('toaddresses') || u.searchParams.get('to') || '';
      return { badge: proto, label: `${u.hostname}${u.port ? `:${u.port}` : ''}${to ? ` → ${to}` : ''}` };
    }
    return { badge: proto, label: `${u.hostname}${u.pathname !== '/' ? u.pathname : ''}` };
  } catch {
    return { badge: 'URL', label: raw.slice(0, 42) };
  }
}

function getConfiguredChannels(n: NotificationSettings): Array<{ key: string; badge: string; label: string }> {
  const list: Array<{ key: string; badge: string; label: string }> = [];
  if (n.serviceUrls) {
    for (const line of n.serviceUrls.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const info = describeServiceUrl(trimmed);
      list.push({ key: `url:${fnv1aHex(trimmed)}`, ...info });
    }
  }
  if (n.smtpUrl?.trim()) {
    const info = describeServiceUrl(n.smtpUrl.trim());
    list.push({ key: 'smtpUrl', ...info });
  }
  if (n.discordWebhook?.trim()) list.push({ key: 'discord', badge: 'DISCORD', label: 'Discord Webhook' });
  if (n.slackWebhook?.trim()) list.push({ key: 'slack', badge: 'SLACK', label: 'Slack Webhook' });
  if (n.telegramBotToken?.trim() && (/^telegram:\/\//i.test(n.telegramBotToken.trim()) || n.telegramChatId?.trim())) {
    list.push({
      key: 'telegram',
      badge: 'TELEGRAM',
      label: n.telegramChatId?.trim() ? `Chat: ${n.telegramChatId.trim()}` : 'Telegram Bot',
    });
  }
  if (n.ntfyUrl?.trim() && n.ntfyTopic?.trim()) {
    list.push({ key: 'ntfy', badge: 'NTFY', label: `${n.ntfyUrl.trim()}/${n.ntfyTopic.trim()}` });
  }
  if (n.gotifyUrl?.trim() && n.gotifyToken?.trim()) {
    list.push({ key: 'gotify', badge: 'GOTIFY', label: n.gotifyUrl.trim() });
  }
  if (n.customWebhook?.trim()) {
    list.push({ key: 'webhook', badge: 'WEBHOOK', label: n.customWebhook.trim() });
  }
  return list;
}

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
  const [serverQuery, setServerQuery] = useState('');
  const [serverMode, setServerMode] = useState<'auto' | 'list' | 'manual'>('auto');
  const [loadingServers, setLoadingServers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [testNotifStatus, setTestNotifStatus] = useState<string>('');
  const [briefingStatus, setBriefingStatus] = useState<string>('');
  const [heartbeatStatus, setHeartbeatStatus] = useState<HeartbeatStatus | null>(null);
  const [testingHb, setTestingHb] = useState(false);
  const [logs, setLogs] = useState<Array<{ id: number; created_at: string; channel: string; event: string; status: string; error_message?: string }>>([]);

  useEffect(() => {
    api
      .getSettings()
      .then((r) => {
        setSettings(r.settings);
        if (r.heartbeatStatus) setHeartbeatStatus(r.heartbeatStatus);
        if (r.settings.ooklaServerId) {
          setServerMode('manual');
        }
      })
      .catch(() => {});
    api.getCapabilities().then(setCaps).catch(() => {});
    api.getNotificationLogs().then((r) => setLogs(r.logs)).catch(() => {});
  }, []);

  if (!settings) {
    return <div className="py-12 text-center text-sm text-slate-400">{t.common.loading}</div>;
  }

  const handleSave = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      if (res.heartbeatStatus) setHeartbeatStatus(res.heartbeatStatus);
      onSaved(res.settings, res.nextRun);
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2500);
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleTestHeartbeat = async () => {
    setTestingHb(true);
    try {
      const res = await api.testHeartbeat(settings.heartbeat.url);
      setHeartbeatStatus(res.result);
    } catch (err) {
      setHeartbeatStatus({
        lastSentAt: new Date().toISOString(),
        lastOk: false,
        lastStatusCode: null,
        lastError: (err as Error).message,
      });
    } finally {
      setTestingHb(false);
    }
  };

  const handleFetchOoklaServers = async (q = '') => {
    setLoadingServers(true);
    try {
      const res = await api.getOoklaServers(q);
      setOoklaServers(res.servers);
      setServerMode('list');
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setLoadingServers(false);
    }
  };

  const toggleFavorite = async (s: OoklaServer) => {
    const sid = String(s.id);
    const exists = (settings.favoriteServers || []).some((f) => String(f.id) === sid && f.engine === 'ookla');
    const nextFavs = exists
      ? (settings.favoriteServers || []).filter((f) => !(String(f.id) === sid && f.engine === 'ookla'))
      : [
          ...(settings.favoriteServers || []),
          { id: sid, name: s.name, location: s.location, country: s.country, engine: 'ookla' as const },
        ];
    setSettings({ ...settings, favoriteServers: nextFavs });
  };

  const handleTestNotification = async (channelKey?: string) => {
    setTestNotifStatus('Sending...');
    await api.updateSettings(settings);
    const res = await api.testNotifications(channelKey);
    if (res.results.length === 0) {
      setTestNotifStatus('No notification channel configured');
    } else {
      setTestNotifStatus(res.results.map((r) => `${r.channel}: ${r.ok ? 'OK' : r.error}`).join(' · '));
    }
    api.getNotificationLogs().then((r) => setLogs(r.logs)).catch(() => {});
  };

  const eventOptions: Array<{ key: NotificationEventKey; label: string }> = [
    { key: 'threshold', label: lang === 'it' ? 'Soglie' : 'Thresholds' },
    { key: 'failure', label: lang === 'it' ? 'Test Fallito' : 'Test Failed' },
    { key: 'monitorDown', label: lang === 'it' ? 'Monitor Down/Up' : 'Monitor Down/Up' },
    { key: 'outage', label: lang === 'it' ? 'Outage WAN' : 'WAN Outage' },
    { key: 'ipChange', label: lang === 'it' ? 'Cambio IP' : 'IP Change' },
    { key: 'briefing', label: 'Briefing' },
    { key: 'success', label: lang === 'it' ? 'Ogni Speedtest' : 'Every Test' },
  ];

  const getChannelEventState = (channelKey: string, eventKey: NotificationEventKey): boolean => {
    const rule = settings.notifications.channelRules?.[channelKey];
    if (rule && typeof rule[eventKey] === 'boolean') return Boolean(rule[eventKey]);
    const globals: Record<NotificationEventKey, boolean> = {
      threshold: settings.notifications.notifyOnThreshold,
      failure: settings.notifications.notifyOnFailure,
      monitorDown: settings.notifications.notifyOnMonitorDown,
      outage: settings.notifications.notifyOnOutage,
      ipChange: settings.notifications.notifyOnIpChange,
      briefing: true,
      success: settings.notifications.notifyOnSuccess,
    };
    return globals[eventKey];
  };

  const setChannelRule = (channelKey: string, updater: (prev: ChannelRule) => ChannelRule) => {
    const existingRules = settings.notifications.channelRules || {};
    // Initialize full snapshot on first customization so global fallback doesn't surprise user
    const currentSnapshot: ChannelRule = {};
    for (const ev of eventOptions) {
      currentSnapshot[ev.key] = getChannelEventState(channelKey, ev.key);
    }
    const nextRule = updater({ ...currentSnapshot, ...(existingRules[channelKey] || {}) });
    setSettings({
      ...settings,
      notifications: {
        ...settings.notifications,
        channelRules: {
          ...existingRules,
          [channelKey]: nextRule,
        },
      },
    });
  };

  const configuredChannels = getConfiguredChannels(settings.notifications);

  const handleTestBriefing = async () => {
    setBriefingStatus('Sending...');
    await api.updateSettings(settings);
    const res = await api.testBriefing();
    if (res.results.length === 0) {
      setBriefingStatus('No notification channel configured');
    } else {
      setBriefingStatus(res.results.map((r) => `${r.channel}: ${r.ok ? 'OK' : r.error}`).join(' · '));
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

      {saveError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {saveError}
        </div>
      )}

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
          <div className="pt-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs text-slate-300 font-medium">{t.settings.ooklaServer}</label>
              <div className="inline-flex rounded-xl bg-slate-950 border border-white/10 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setServerMode('auto');
                    setSettings({ ...settings, ooklaServerId: '' });
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                    serverMode === 'auto' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.settings.serverModeAuto}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setServerMode('list');
                    if (ooklaServers.length === 0) {
                      handleFetchOoklaServers('');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                    serverMode === 'list' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.settings.serverModeList}
                </button>
                <button
                  type="button"
                  onClick={() => setServerMode('manual')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                    serverMode === 'manual' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.settings.serverModeManual}
                </button>
              </div>
            </div>

            {serverMode === 'manual' && (
              <input
                value={settings.ooklaServerId}
                onChange={(e) => setSettings({ ...settings, ooklaServerId: e.target.value })}
                placeholder={t.settings.serverIdPlaceholder}
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            )}

            {serverMode === 'list' && (
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={serverQuery}
                      onChange={(e) => setServerQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleFetchOoklaServers(serverQuery);
                        }
                      }}
                      placeholder={t.settings.searchServer}
                      className="w-full rounded-xl bg-slate-950 border border-white/10 pl-8 pr-3 py-2 text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleFetchOoklaServers(serverQuery)}
                    disabled={loadingServers}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 disabled:opacity-50"
                  >
                    {loadingServers ? t.common.loading : lang === 'it' ? 'Cerca città' : 'Search city'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setServerQuery('');
                      handleFetchOoklaServers('');
                    }}
                    disabled={loadingServers}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    {lang === 'it' ? 'Vicini' : 'Nearby'}
                  </button>
                </div>

                {ooklaServers.length > 0 && (
                  <div className="max-h-52 overflow-y-auto space-y-1.5 rounded-xl bg-slate-950/60 border border-white/8 p-2">
                    {ooklaServers.map((s) => {
                      const selected = settings.ooklaServerId === String(s.id);
                      const starred = (settings.favoriteServers || []).some(
                        (f) => String(f.id) === String(s.id) && f.engine === 'ookla'
                      );
                      return (
                        <div
                          key={s.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                            selected ? 'bg-cyan-500/15 border border-cyan-500/40' : 'hover:bg-white/5 border border-transparent'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSettings({ ...settings, ooklaServerId: String(s.id) })}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="font-medium text-white truncate">
                              #{s.id} — {s.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {[s.location, s.country].filter(Boolean).join(', ')}
                              {s.distance != null ? ` · ${s.distance} km` : ''}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleFavorite(s)}
                            className={`p-1.5 rounded-lg ${
                              starred ? 'text-amber-400 bg-amber-500/15' : 'text-slate-500 hover:text-amber-300'
                            }`}
                            title="Preferito"
                          >
                            <Star className={`w-3.5 h-3.5 ${starred ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {settings.engine === 'librespeed' && (
          <div className="pt-2">
            <label className="block text-xs text-slate-300 mb-1">LibreSpeed Server ID ({t.settings.serverModeAuto})</label>
            <input
              value={settings.librespeedServerId}
              onChange={(e) => setSettings({ ...settings, librespeedServerId: e.target.value })}
              placeholder={t.settings.serverIdPlaceholder}
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
            />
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

        {settings.scheduleEnabled && (
          <ScheduleBuilder
            value={settings.scheduleConfig}
            onChange={(nextCfg) => setSettings({ ...settings, scheduleConfig: nextCfg })}
            lang={lang}
          />
        )}

        <div className="max-w-xs">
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
      </section>

      {/* SLA Contract & Network Briefing */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">
                {lang === 'it' ? 'SLA Contratto ISP' : 'ISP Contract SLA'}
              </h2>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-300">
              <input
                type="checkbox"
                checked={settings.sla.enabled}
                onChange={(e) => setSettings({ ...settings, sla: { ...settings.sla, enabled: e.target.checked } })}
                className="accent-emerald-400 w-4 h-4"
              />
              {t.common.enabled}
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Download (Mbps)</label>
              <input
                type="number"
                value={settings.sla.contractDownloadMbps}
                onChange={(e) =>
                  setSettings({ ...settings, sla: { ...settings.sla, contractDownloadMbps: Number(e.target.value) } })
                }
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Upload (Mbps)</label>
              <input
                type="number"
                value={settings.sla.contractUploadMbps}
                onChange={(e) =>
                  setSettings({ ...settings, sla: { ...settings.sla, contractUploadMbps: Number(e.target.value) } })
                }
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-sky-400" />
              <h2 className="text-base font-semibold text-white">
                {lang === 'it' ? 'Briefing Periodico Rete' : 'Scheduled Network Briefing'}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleTestBriefing}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-white/10"
              >
                <Send className="w-3 h-3" />
                {lang === 'it' ? 'Test Briefing' : 'Test Briefing'}
              </button>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={settings.briefing.enabled}
                  onChange={(e) =>
                    setSettings({ ...settings, briefing: { ...settings.briefing, enabled: e.target.checked } })
                  }
                  className="accent-sky-400 w-4 h-4"
                />
                {t.common.enabled}
              </label>
            </div>
          </div>
          {briefingStatus && <div className="text-xs text-cyan-300 font-mono">{briefingStatus}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">{lang === 'it' ? 'Frequenza' : 'Frequency'}</label>
              <select
                value={settings.briefing.frequency}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    briefing: { ...settings.briefing, frequency: e.target.value as 'daily' | 'weekly' },
                  })
                }
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
              >
                <option value="daily">{lang === 'it' ? 'Giornaliero' : 'Daily'}</option>
                <option value="weekly">{lang === 'it' ? 'Settimanale (Lun)' : 'Weekly (Mon)'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">{lang === 'it' ? 'Orario' : 'Time'}</label>
              <input
                type="time"
                value={settings.briefing.time}
                onChange={(e) =>
                  setSettings({ ...settings, briefing: { ...settings.briefing, time: e.target.value } })
                }
                className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white font-mono"
              />
            </div>
          </div>
        </section>
      </div>

      {/* External Heartbeat (Dead Man's Switch - Zero open ports) */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">
              {lang === 'it' ? 'Heartbeat Esterno (Senza Porte Aperte)' : 'External Heartbeat (Zero Open Ports)'}
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={testingHb}
              onClick={handleTestHeartbeat}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-white/10 disabled:opacity-50"
            >
              <Send className="w-3 h-3" />
              {testingHb ? '...' : lang === 'it' ? 'Test Ping' : 'Test Ping'}
            </button>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-300">
              <input
                type="checkbox"
                checked={settings.heartbeat.enabled}
                onChange={(e) =>
                  setSettings({ ...settings, heartbeat: { ...settings.heartbeat, enabled: e.target.checked } })
                }
                className="accent-emerald-400 w-4 h-4"
              />
              {t.common.enabled}
            </label>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          {lang === 'it'
            ? 'Invia un ping periodico verso Healthchecks.io, Better Stack o Uptime Kuma Push senza aprire porte sul router. Se cade la linea di casa, il servizio esterno ti avvisa subito su Telegram/Email.'
            : 'Periodically pings Healthchecks.io, Better Stack, or Uptime Kuma Push with no router ports open. If your WAN drops, the external service alerts you immediately.'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            value={settings.heartbeat.url}
            onChange={(e) =>
              setSettings({ ...settings, heartbeat: { ...settings.heartbeat, url: e.target.value } })
            }
            placeholder="https://hc-ping.com/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            className="sm:col-span-3 rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs sm:text-sm text-white font-mono"
          />
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={15}
              max={3600}
              value={settings.heartbeat.intervalSec}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  heartbeat: { ...settings.heartbeat, intervalSec: Number(e.target.value) },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-xs sm:text-sm text-white font-mono"
            />
            <span className="text-xs text-slate-400 shrink-0">sec</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '30s', sec: 30 },
              { label: '1m', sec: 60 },
              { label: '2m', sec: 120 },
              { label: '5m', sec: 300 },
            ].map((opt) => (
              <button
                key={opt.sec}
                type="button"
                onClick={() =>
                  setSettings({ ...settings, heartbeat: { ...settings.heartbeat, intervalSec: opt.sec } })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                  settings.heartbeat.intervalSec === opt.sec
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {heartbeatStatus?.lastSentAt && (
            <div className={`text-[11px] font-mono ${heartbeatStatus.lastOk ? 'text-emerald-300' : 'text-rose-400'}`}>
              {heartbeatStatus.lastOk
                ? `OK (${heartbeatStatus.lastStatusCode}) · ${new Date(heartbeatStatus.lastSentAt).toLocaleTimeString()}`
                : `ERR: ${heartbeatStatus.lastError} · ${new Date(heartbeatStatus.lastSentAt).toLocaleTimeString()}`}
            </div>
          )}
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
            onClick={() => handleTestNotification()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10"
          >
            <Send className="w-3.5 h-3.5 text-cyan-400" />
            {t.settings.testNotification}
          </button>
        </div>

        {testNotifStatus && <div className="text-xs text-cyan-300 font-mono">{testNotifStatus}</div>}

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-xs text-slate-300 font-medium mb-1">
              {lang === 'it'
                ? 'URL Shoutrrr / Servizi (uno per riga — compatibile con Netronome)'
                : 'Shoutrrr / Service URLs (one per line — Netronome compatible)'}
            </label>
            <textarea
              rows={3}
              placeholder={
                'telegram://<bot_token>@telegram/?chats=<chat_id>\nsmtp://<user>@<smtp_host>:587/?fromaddress=<from>&toaddresses=<to>'
              }
              value={settings.notifications.serviceUrls}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  notifications: { ...settings.notifications, serviceUrls: e.target.value },
                })
              }
              className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white font-mono text-xs"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              {lang === 'it'
                ? 'Supporta telegram://, smtp://, smtps://, discord://, slack://, ntfy://, gotify://, https://'
                : 'Supports telegram://, smtp://, smtps://, discord://, slack://, ntfy://, gotify://, https://'}
            </p>
          </div>

          <input
            placeholder="Email SMTP URL (smtp://... or smtps://...)"
            value={settings.notifications.smtpUrl}
            onChange={(e) =>
              setSettings({
                ...settings,
                notifications: { ...settings.notifications, smtpUrl: e.target.value },
              })
            }
            className="w-full rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-white font-mono"
          />
        </div>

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
            placeholder="Telegram Bot Token (or telegram:// URL)"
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

        {/* Per-channel event routing matrix */}
        <div className="pt-3 border-t border-white/8 space-y-3">
          <div>
            <div className="text-xs font-semibold text-white">
              {lang === 'it' ? 'Cosa notificare su ciascun canale' : 'Events per notification channel'}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {lang === 'it'
                ? 'Seleziona gli eventi specifici per ogni canale configurato sopra.'
                : 'Select specific events to send to each configured channel.'}
            </p>
          </div>

          {configuredChannels.length === 0 ? (
            <div className="rounded-xl bg-slate-950/60 border border-white/5 px-3 py-3 text-xs text-slate-500">
              {lang === 'it'
                ? 'Inserisci almeno un canale qui sopra (es. URL telegram:// o smtp://) per configurare cosa notificare.'
                : 'Add at least one channel above (e.g. telegram:// or smtp:// URL) to configure per-channel events.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {configuredChannels.map((ch) => (
                <div key={ch.key} className="rounded-xl bg-slate-950/70 border border-white/10 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {ch.badge}
                      </span>
                      <span className="text-xs font-mono text-slate-200 truncate">{ch.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setChannelRule(ch.key, () => ({
                            threshold: true,
                            failure: true,
                            monitorDown: true,
                            outage: true,
                            ipChange: true,
                            briefing: true,
                            success: true,
                          }))
                        }
                        className="px-2 py-1 rounded-lg text-[10px] bg-slate-900 hover:bg-slate-800 text-slate-300 border border-white/10"
                      >
                        {lang === 'it' ? 'Tutti' : 'All'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setChannelRule(ch.key, () => ({
                            threshold: true,
                            failure: true,
                            monitorDown: true,
                            outage: true,
                            ipChange: false,
                            briefing: false,
                            success: false,
                          }))
                        }
                        className="px-2 py-1 rounded-lg text-[10px] bg-slate-900 hover:bg-slate-800 text-slate-300 border border-white/10"
                      >
                        {lang === 'it' ? 'Solo Critici' : 'Critical Only'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTestNotification(ch.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30"
                      >
                        <Send className="w-2.5 h-2.5" />
                        Test
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {eventOptions.map((ev) => {
                      const active = getChannelEventState(ch.key, ev.key);
                      return (
                        <button
                          key={ev.key}
                          type="button"
                          onClick={() =>
                            setChannelRule(ch.key, (prev) => ({
                              ...prev,
                              [ev.key]: !active,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                              : 'bg-slate-900/80 border-white/8 text-slate-500 hover:text-slate-300'
                          }`}
                        >
                          {active ? '✓ ' : ''}
                          {ev.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <details className="pt-2 text-xs text-slate-400">
          <summary className="cursor-pointer hover:text-slate-200 text-[11px]">
            {lang === 'it' ? 'Impostazioni predefinite globali (fallback nuovi canali)' : 'Global default fallbacks'}
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs text-slate-300">
            {[
              ['notifyOnThreshold', t.settings.notifyOnThreshold],
              ['notifyOnFailure', t.settings.notifyOnFailure],
              ['notifyOnMonitorDown', t.settings.notifyOnMonitor],
              ['notifyOnOutage', lang === 'it' ? 'Avvisa su caduta linea WAN (Outage)' : 'Notify on WAN Outage'],
              ['notifyOnIpChange', lang === 'it' ? 'Avvisa su cambio IP pubblico WAN' : 'Notify on WAN IP change'],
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
        </details>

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

      {/* Home Assistant REST Integration */}
      <section className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Home className="w-4 h-4 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Home Assistant REST Sensor</h2>
        </div>
        <p className="text-xs text-slate-400">
          {lang === 'it'
            ? 'Endpoint JSON pronto per Home Assistant: GET /api/ha/sensors'
            : 'Ready-to-use JSON endpoint for Home Assistant: GET /api/ha/sensors'}
        </p>
        <pre className="rounded-xl bg-black/60 border border-white/10 p-3 text-[11px] font-mono text-cyan-300 overflow-x-auto">{`sensor:
  - platform: rest
    name: SpeedMonitor
    resource: ${window.location.origin}/api/ha/sensors
    scan_interval: 300
    value_template: "{{ value_json.download_mbps }}"
    unit_of_measurement: "Mbps"
    json_attributes:
      - upload_mbps
      - ping_ms
      - jitter_ms
      - bufferbloat_grade
      - external_ip
      - line_online
      - sla_download_pct`}</pre>
      </section>
    </div>
  );
}
