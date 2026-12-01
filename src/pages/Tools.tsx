import { useState } from 'react';
import { Globe, Network, Play, Terminal } from 'lucide-react';
import { api } from '../api';
import type { Lang } from '../i18n';
import { translations } from '../i18n';

export function Tools({ lang }: { lang: Lang }) {
  const t = translations[lang];
  const [activeTool, setActiveTool] = useState<'ping' | 'traceroute' | 'dns'>('ping');
  const [host, setHost] = useState('1.1.1.1');
  const [pingMode, setPingMode] = useState<'icmp' | 'tcp'>('icmp');
  const [port, setPort] = useState(443);
  const [domain, setDomain] = useState('cloudflare.com');
  const [recordType, setRecordType] = useState('A');
  const [dnsProtocol, setDnsProtocol] = useState<'system' | 'udp' | 'tcp' | 'dot' | 'doh'>('system');
  const [resolverIp, setResolverIp] = useState('1.1.1.1');
  const [dnsSni, setDnsSni] = useState('');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string>('');
  const [error, setError] = useState<string>('');

  const handleRun = async (e: React.FormEvent) => {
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
        const res = await api.runDns({
          domain,
          recordType,
          resolverIp,
          protocol: dnsProtocol,
          sni: dnsSni,
        });
        setOutput(JSON.stringify(res, null, 2));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-white">{t.tools.title}</h1>
        <p className="text-xs sm:text-sm text-slate-400">{t.tools.subtitle}</p>
      </div>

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

      <form onSubmit={handleRun} className="rounded-2xl border border-white/8 bg-slate-900/75 p-4 space-y-3">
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
            <select
              value={dnsProtocol}
              onChange={(e) => {
                const p = e.target.value as 'system' | 'udp' | 'tcp' | 'dot' | 'doh';
                setDnsProtocol(p);
                if (p === 'doh' && !resolverIp.startsWith('http')) {
                  setResolverIp('https://cloudflare-dns.com/dns-query');
                } else if (p !== 'doh' && resolverIp.startsWith('http')) {
                  setResolverIp('1.1.1.1');
                }
              }}
              className="rounded-xl bg-slate-950 border border-white/10 px-3 py-2 text-sm text-white"
            >
              <option value="system">System DNS</option>
              <option value="udp">UDP (:53)</option>
              <option value="tcp">TCP (:53)</option>
              <option value="dot">DoT (:853)</option>
              <option value="doh">DoH (HTTPS)</option>
            </select>
            <input
              value={resolverIp}
              onChange={(e) => setResolverIp(e.target.value)}
              placeholder={dnsProtocol === 'doh' ? 'https://cloudflare-dns.com/dns-query' : t.tools.resolver}
              className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2 text-sm text-white font-mono"
            />
            {dnsProtocol === 'dot' && (
              <input
                value={dnsSni}
                onChange={(e) => setDnsSni(e.target.value)}
                placeholder="TLS SNI (es. cloudflare-dns.com)"
                className="sm:col-span-2 rounded-xl bg-slate-950 border border-white/10 px-3.5 py-2 text-sm text-white font-mono"
              />
            )}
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
  );
}
