import start from "@tanstack/solid-start/server-entry";
import mapAssets from "virtual:map-assets";
import { api } from "./api";
import type { Env } from "./auth";
import { refreshMenus } from "./menus";
import { refreshTiles, serveTile } from "./tiles";
import { translateMenus } from "./translate";

/** The weekly tile refresh: Monday 03:00 KST. The hourly menu cron never runs at 18:00 UTC. */
const TILES_CRON = "0 18 * * SUN";
// MapLibre asks for a glyph range when a label has a character in it. Only the ranges that campus
// labels use are in public/fonts. Any other range gets an empty glyph set, not a 404.
const FONT_RANGE = /^\/fonts\/[^/]+\/\d+-\d+\.pbf$/;
// The map code, worker, tiles and fonts, which the page otherwise asks for only after its own
// JavaScript runs. With this header the browser fetches them in parallel with that JavaScript.
const href = (path: string) => `<${encodeURI(path)}>`;
const MAP_PRELOAD = mapAssets
  .map((path) =>
    path.endsWith(".js")
      ? `${href(path)}; rel=modulepreload`
      : path.endsWith(".css")
        ? `${href(path)}; rel=preload; as=style; crossorigin`
        : `${href(path)}; rel=preload; as=fetch; crossorigin`,
  )
  .join(", ");

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const started = Date.now();
      const response = await api(request, env, url);
      // Workers advance the clock on I/O, so this is the time spent waiting on D1, R2 and Google.
      const timed = new Response(response.body, response);
      timed.headers.append("Server-Timing", `worker;dur=${Date.now() - started}`);
      return timed;
    }
    if (url.pathname.startsWith("/tiles/")) return serveTile(request, env, url, ctx);
    if (FONT_RANGE.test(url.pathname)) {
      return new Response(null, {
        headers: {
          "content-type": "application/x-protobuf",
          "cache-control": "public, max-age=604800",
        },
      });
    }
    // Pages render in the language from the `lang` cookie or Accept-Language (src/i18n.ts).
    const response = await start.fetch(request);
    if (!response.headers.get("content-type")?.startsWith("text/html")) return response;
    const page = new Response(response.body, response);
    page.headers.append("Vary", "Cookie, Accept-Language");
    if (MAP_PRELOAD) page.headers.append("Link", MAP_PRELOAD);
    return page;
  },
  async scheduled(controller, env) {
    const time = controller.scheduledTime;
    if (controller.cron === TILES_CRON) return refreshTiles(env, time);
    const refreshed = await refreshMenus(env.DB, time).then(
      () => null,
      (error: unknown) => error,
    );
    // Translate even when some pages failed, so the pages that loaded get English.
    await translateMenus(env.DB, env.GEMINI_API_KEY, time);
    if (refreshed) throw new Error("Menu refresh failed.", { cause: refreshed });
  },
} satisfies ExportedHandler<Env>;
