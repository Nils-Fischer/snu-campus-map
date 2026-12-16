import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { defineConfig } from "vite-plus";
import { MAP_DATA_PREFETCH } from "./src/map-prefetch";

// What the Worker's Link header names (virtual:map-assets): the client build's map chunk, its CSS
// and the MapLibre worker, then the first tiles and fonts. The client builds before the Worker.
// The config computes the tile list, so the Worker bundle does not include the campus data.
let mapAssets: string[] | undefined;
const MAP_ASSETS_ID = "virtual:map-assets";

export default defineConfig({
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" }, persistState: { path: "./.wrangler/state" } }),
    tanstackStart(),
    solid({ ssr: true }),
    {
      name: "map-assets",
      generateBundle(_, bundle) {
        if (this.environment.name !== "client") return;
        const files = Object.values(bundle);
        const map = files.find(
          (file) => file.type === "chunk" && file.facadeModuleId?.endsWith("/src/map.ts"),
        );
        const worker = files.find(
          (file) =>
            file.type === "asset" &&
            file.originalFileNames.some((name) => name.endsWith("maplibre-gl-worker.mjs")),
        );
        if (map?.type !== "chunk" || !worker) this.error("map-assets: map chunk or worker missing");
        mapAssets = [
          ...[map.fileName, ...(map.viteMetadata?.importedCss ?? []), worker.fileName].map(
            (name) => `/${name}`,
          ),
          ...MAP_DATA_PREFETCH,
        ];
      },
      resolveId(id) {
        return id === MAP_ASSETS_ID ? `\0${MAP_ASSETS_ID}` : undefined;
      },
      load(id) {
        if (id !== `\0${MAP_ASSETS_ID}`) return;
        // In dev the files have no hashed names; the page's own prefetch still runs.
        if (this.environment.mode === "dev") return "export default [];";
        if (!mapAssets) this.error("map-assets: the client must build before the Worker");
        return `export default ${JSON.stringify(mapAssets)};`;
      },
    },
    {
      name: "offline-assets",
      generateBundle(_, bundle) {
        if (this.environment.name !== "client") return;
        const pending = Object.values(bundle)
          .filter(
            (file) =>
              file.type === "chunk" &&
              (file.isEntry || file.facadeModuleId?.includes("/src/routes/")),
          )
          .map((file) => file.fileName);
        const assets = new Set<string>();
        for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
          if (assets.has(name)) continue;
          assets.add(name);
          const file = bundle[name];
          if (file?.type === "chunk") {
            pending.push(
              ...file.imports,
              ...(file.viteMetadata?.importedCss ?? []),
              ...(file.viteMetadata?.importedAssets ?? []),
            );
          }
        }
        this.emitFile({
          type: "asset",
          fileName: "offline-assets.json",
          source: JSON.stringify([...assets].sort().map((name) => `/${name}`)),
        });
      },
    },
  ],
});
