# SpeedMonitor

Dashboard self-hosted per il monitoraggio di **banda (Download/Upload), latenza, jitter e packet loss**, pronta per **Docker & Portainer Auto-Deploy da Git** (esattamente come `WeatherDash`), ottimizzata per **Desktop e Mobile (PWA)**.

## Perché SpeedMonitor invece di Netronome?
Netronome utilizza `speedtest-go` (libreria non ufficiale in Go che fa reverse-engineering del protocollo Ookla e soffre frequentemente di errori e blocchi).
**SpeedMonitor** integra direttamente la **CLI ufficiale Ookla Speedtest (`speedtest` C++)** dentro l'immagine Docker, con streaming JSON in tempo reale (`--format=json --progress=yes`), garantendo massima precisione e stabilità.

---

## Funzionalità Principali
- **Multi-Motore**:
  - **Official Ookla CLI** (predefinito): download/upload Mbps, ping, jitter, packet loss %, ISP, IP esterno, scelta server Ookla e link diretto a `speedtest.net/result/...`.
  - **Cloudflare HTTP Edge (`builtin-http`)**: motore integrato zero-dipendenze.
  - **LibreSpeed CLI** & **iperf3** (opzionali per test LAN/WireGuard/VPS).
- **Monitoraggio Continuo Packet Loss & Ping**: sonde ICMP o TCP verso `1.1.1.1`, `8.8.8.8`, gateway o host personalizzati, con uptime 24h e sparkline.
- **Pianificazione Automatica (Cron)** + **Soglie & Notifiche**: Discord, Slack, Telegram, ntfy, Gotify o Webhook JSON.
- **Strumenti Diagnostica**: Ping, Traceroute e DNS Lookup direttamente dalla UI.
- **Web + Mobile (PWA)**: sidebar su desktop, bottom navigation su mobile, grafici SVG interattivi touch/hover, export CSV/JSON, lingua **IT / EN** e protezione opzionale con `AUTH_PASSWORD`.

---

## 🚀 Deploy su Portainer con Auto-Deploy (`git push`)

Configurato sul modello di `WeatherDash` (porta default `3006` per non sovrapporsi alla `3005`):

1. Fai push di questa cartella sul tuo repository Git (GitHub / Gitea / GitLab).
2. Apri **Portainer** → **Stacks** → **Add stack**.
3. Nome stack: `speedmonitor`.
4. **Build method**: seleziona **Repository**.
5. Inserisci l'URL del tuo repository Git e **Compose path**: `docker-compose.yml`.
6. Attiva **GitOps updates** (Polling o Webhook) così ad ogni `git push` Portainer scarica, ricostruisce l'immagine e riavvia il container automaticamente.
7. *(Opzionale)* Nelle **Environment variables** dello stack puoi personalizzare:
   - `HOST_PORT` (default `3006`)
   - `DATA_PATH` (default `/docker/speedmonitor`)
   - `AUTH_PASSWORD` (lascia vuoto per accesso libero in LAN)
8. Clicca su **Deploy the stack**.

L'app sarà raggiungibile su `http://<IP_SERVER>:3006` (con database persistente SQLite in `/docker/speedmonitor/speedmonitor.db`).

---

## 🐳 Docker Compose (da terminale)
```bash
docker compose up -d --build
```

## 💻 Avvio Locale (Windows / Node.js 22+)
```bash
npm install
npm run build
npm start
```
*(Oppure doppio clic su `start.bat` / `docker-start.bat`)*
