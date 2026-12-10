# SNU campus map

An interactive map of Seoul National University's Gwanak campus, with facility search, opening hours, utility layers, and daily cafeteria menus. The website is in `web/` and runs at https://gwanak-passport.nils-fischer7.workers.dev.

The dataset is in [data/](data/README.md): 229 buildings, 211 spots, and 494 utilities. It is maintained by hand and checked with one script.

```sh
uv run python scripts/dataset.py check
```

## Website

`web/` uses TanStack Start, Solid 2, and Vite+. The campus views are written in ReactiveScript. A Cloudflare Worker renders the site, serves `/api/menus`, caches self-hosted Protomaps vector tiles from R2 (`gwanak-passport-photos`, kept under its historical name), and stores scraped cafeteria menus and translations in the D1 database `gwanak-passport`.

```sh
cd web
vp install
vp run data       # check the dataset in ../data
vp run db:migrate:local
vp dev            # site and API in the local Worker
vp run deploy     # build and deploy to Cloudflare
```

`web/.dev.vars` holds optional Worker variables for local development:

| Variable | Value |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio key for menu dish translations |

For a first deployment, run the following commands.

```sh
cd web
vp exec wrangler r2 bucket create gwanak-passport-photos
vp exec wrangler secret put GEMINI_API_KEY
vp run db:migrate                                 # wrangler d1 migrations apply gwanak-passport --remote
vp run deploy
```
