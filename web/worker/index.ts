import start from "@tanstack/solid-start/server-entry";
import { api } from "./api";
import type { Env } from "./auth";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return url.pathname.startsWith("/api/") ? api(request, env, url) : start.fetch(request);
  },
} satisfies ExportedHandler<Env>;
