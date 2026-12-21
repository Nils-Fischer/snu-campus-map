# SNU campus map

An interactive map of Seoul National University's Gwanak campus, with facility search, opening hours, utility layers, and daily cafeteria menus. It runs at https://gwanak-passport.nils-fischer7.workers.dev.

## Layout

This repo is a Vite+ monorepo. pnpm is the package manager.

| Path                                       | Contents                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web/README.md)           | The website and its Cloudflare Worker: TanStack Start, Solid 2 and ReactiveScript.                    |
| [`apps/mobile`](apps/mobile/README.md)     | The iOS and Android app: Expo Router and MapLibre React Native.                                       |
| `packages/campus`                          | Logic that the website and the app share: places, hours, messages, URLs, menus and the basemap style. |
| [`packages/data`](packages/data/README.md) | The campus dataset (229 buildings, 207 spots, 494 utilities) and its checks.                          |

## Commands

```sh
vp install
vp check            # format, lint and type check all packages
vp run test         # tests in all packages, including the dataset checks
vp run dev          # website and API in the local Worker
vp run dev:mobile   # Metro for the mobile app
vp run deploy       # build the website and deploy it to Cloudflare
vp run data:format  # write the dataset in canonical form
```

A push to `main` deploys the website (`.vite-hooks/pre-push`).
