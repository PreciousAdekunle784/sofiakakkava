# Deployment

The app is a single Node.js process with an embedded SQLite database. That keeps hosting simple and fast, with one rule: **the database and uploads must live on a persistent disk**, and you run **one instance** (see *Scaling* below).

## Requirements

- Node.js ≥ 20.11 (22 LTS recommended) — or Docker
- A persistent volume (1 GB is plenty to start)
- HTTPS in front of the app (any host or reverse proxy)

## Option A — Docker (Fly.io, Railway, Render, a VPS…)

```bash
docker build -t sofia-funnel .
```

```bash
docker run -d --name sofia-funnel -p 3000:3000 -v sofia-data:/data --env-file .env --restart unless-stopped sofia-funnel
```

The image stores data in `/data` (`DATABASE_PATH=/data/funnel.db`, `UPLOAD_DIR=/data/uploads`) — mount your volume there. A `HEALTHCHECK` calls `/healthz`.

## Option B — Node on a VPS

```bash
git clone <repo> && cd sofiakakkava
```

```bash
npm ci --omit=dev
```

```bash
cp .env.example .env && nano .env    # set the required production variables
```

```bash
npm run migrate && npm run create-admin
```

Run `npm start` under a process manager (systemd, pm2) and put Nginx/Caddy in front for TLS. Example systemd unit:

```ini
[Service]
WorkingDirectory=/srv/sofiakakkava
EnvironmentFile=/srv/sofiakakkava/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
User=www-data
```

Caddy (automatic HTTPS):

```
apply.sofiakakkava.com {
  reverse_proxy 127.0.0.1:3000
}
```

## Production environment

Minimum (see [ENVIRONMENT.md](ENVIRONMENT.md)):

```
NODE_ENV=production
BASE_URL=https://apply.sofiakakkava.com
SESSION_SECRET=<openssl rand -hex 32>
APP_ENCRYPTION_KEY=<openssl rand -hex 32>
IP_HASH_SALT=<openssl rand -hex 32>
TRUST_PROXY=1
DATABASE_PATH=/data/funnel.db
UPLOAD_DIR=/data/uploads
```

The server refuses to start in production without these. Keep the three secrets in your host’s secret manager and back them up — losing `SESSION_SECRET` breaks links in emails already sent; losing `APP_ENCRYPTION_KEY` means re-entering integration keys.

## Domain

Use a subdomain such as `apply.sofiakakkava.com` or route `sofiakakkava.com/` to this app. Update `BASE_URL` to match exactly — it’s used for email links, webhooks, the sitemap and the cross-origin check.

## Migrations

Migrations in `migrations/` run automatically at start (each in a transaction, recorded in `schema_migrations`). To run them explicitly: `npm run migrate`. Add new changes as new numbered files; never edit an applied migration.

## Backups

SQLite in WAL mode can be backed up safely while running:

```bash
sqlite3 /data/funnel.db ".backup '/backups/funnel-$(date +%F).db'"
```

Run daily (cron), keep 30 days off-server (e.g. S3/B2 with encryption), and include `/data/uploads`. Alternatively use [Litestream](https://litestream.io) for continuous replication. Test a restore before launch.

## Scaling

One instance comfortably handles far more traffic than a premium coaching funnel receives (thousands of requests per second for cached pages; SQLite writes in microseconds).

If you ever need several instances:

- Move to a shared database (the SQL is standard; Postgres via a small adapter) or keep SQLite on a single writer.
- Replace the in-memory rate limiter in `src/lib/ratelimit.js` with Redis.
- Set `RUN_SCHEDULER=false` on web instances and run exactly one `npm run worker`.

## Monitoring

- `GET /healthz` → `{ ok: true }` when the database responds.
- Errors are logged to stdout/stderr; ship them to your host’s log viewer.
- Admin → Email automation → *Queue* shows failed sends; Admin → Analytics shows server-side conversion failures.
