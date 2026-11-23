import start from "@tanstack/solid-start/server-entry";
import { api } from "./api";
import type { Env } from "./auth";
import { refreshMenus } from "./menus";
import { translateMenus } from "./translate";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return url.pathname.startsWith("/api/") ? api(request, env, url) : start.fetch(request);
  },
  async scheduled(controller, env) {
    const time = controller.scheduledTime;
    const refreshed = await refreshMenus(env.DB, time).then(() => null, (error: unknown) => error);
    // Translate even when some pages failed, so the pages that loaded get English.
    await translateMenus(env.DB, env.GEMINI_API_KEY, time);
    if (refreshed) throw new Error("Menu refresh failed.", { cause: refreshed });
  },
} satisfies ExportedHandler<Env>;
