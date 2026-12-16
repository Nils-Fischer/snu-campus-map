# Website

`apps/web` uses TanStack Start, Solid 2, and Vite+. The campus views are written in ReactiveScript. A Cloudflare Worker renders the site, serves `/api/menus`, caches self-hosted Protomaps vector tiles from R2 (`gwanak-passport-photos`, kept under its historical name), and stores scraped cafeteria menus and translations in the D1 database `gwanak-passport`. The campus dataset comes from `@snu-campus-map/data`.

```sh
vp run db:migrate:local
vp dev            # site and API in the local Worker
vp run deploy     # build and deploy to Cloudflare
```

`apps/web/.dev.vars` holds optional Worker variables for local development:

| Variable         | Value                                           |
| ---------------- | ----------------------------------------------- |
| `GEMINI_API_KEY` | Google AI Studio key for menu dish translations |

For a first deployment, run the following commands in `apps/web`.

```sh
vp exec wrangler r2 bucket create gwanak-passport-photos
vp exec wrangler secret put GEMINI_API_KEY
vp run db:migrate                                 # wrangler d1 migrations apply gwanak-passport --remote
vp run deploy
```
