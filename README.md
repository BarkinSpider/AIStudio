# ChateauSolar — Chateau Lake Solar Telemetry

Live solar dashboard for an off-grid system: EG4 6000XP AIO inverter, EVE Lifepo4 48V 60 kWh battery, Westinghouse 7500DF generator, and a Tracer MPPT charge controller. Reads live telemetry from Prometheus and renders an animated energy-flow diagram, stat trends, weekly insights, and daily/weekly energy charts.

## Data sources

| Source | Prometheus host | Metrics |
|---|---|---|
| EG4 inverter / battery | `http://oracle.inetd.com:9090` | `eg4_*` |
| Tracer MPPT solar | `http://www.inetd.com:9090` | `AGM_Tracer{mode="..."}` |

Both hosts allow CORS (`acao=*`), so the static build can query them directly from the browser.

## Development

```
npm install
npm run dev        # http://localhost:3000
```

The dev server (`server.ts`, Express + Vite middleware) proxies `/api/*` to the Prometheus hosts, so no CORS setup is needed in dev.

## Building a release bundle

The static build bakes the Prometheus URLs in at build time:

```
# PowerShell
$env:VITE_API_BASE='http://oracle.inetd.com:9090'
$env:VITE_TRACER_API_BASE='http://www.inetd.com:9090'
npm run build
```

Output lands in `dist/` (`index.html` + `assets/`). A release zip contains `index.html`, `assets/`, and `VERSIONS.md` at the zip root.

## Deploy

```
curl -L -o solar-dashboard-vX.Y.Z.zip https://github.com/BarkinSpider/ChateauSolar/releases/download/vX.Y.Z/solar-dashboard-vX.Y.Z.zip
unzip -o solar-dashboard-vX.Y.Z.zip -d /home/joe/OpenClaw/workspace/HTML/SolarSite-v0.4/Lake
```

## Notes

- The built app calls Prometheus directly from the browser — no backend required on the web server.
- If the site is served over HTTPS, the browser will block the HTTP Prometheus calls (mixed content). Serve over HTTP or proxy Prometheus through the web server.
- Full version history: [VERSIONS.md](VERSIONS.md).