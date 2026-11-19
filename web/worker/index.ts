import start from "@tanstack/solid-start/server-entry";
import { api } from "./api";
import type { Env } from "./auth";
import { refreshMenus } from "./menus";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return url.pathname.startsWith("/api/") ? api(request, env, url) : start.fetch(request);
  },
  scheduled(controller, env) {
    return refreshMenus(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
