import cloudflareLint from "@cloudflare/oxlint-config";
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
  // The campus dataset lives in ../data, outside the web app.
  server: { fs: { allow: [".", "../data"] } },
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
  fmt: {},
  lint: {
    ...cloudflareLint,
    // TanStack Router generates this file.
    ignorePatterns: [...(cloudflareLint.ignorePatterns ?? []), "src/routeTree.gen.ts"],
    jsPlugins: [
      ...(cloudflareLint.jsPlugins ?? []),
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
    ],
    options: { ...cloudflareLint.options, typeCheck: true },
    rules: {
      ...cloudflareLint.rules,
      "vite-plus/prefer-vite-plus-imports": "error",
      // Fixing it needs runtime validation of API JSON, DOM targets and Object.fromEntries keys. Revisit with a schema library.
      "typescript/no-unsafe-type-assertion": "off",
      // The project writes one-line ifs without braces. Unlinted .rx files do too.
      curly: "off",
      // The project writes T[]. Unlinted .rx files use the same style.
      "typescript/array-type": "off",
      // Small helpers stay next to their only use. The rule also flags reassignable let callbacks.
      "unicorn/consistent-function-scoping": "off",
      // Lists are small, and iterator helpers are not in the ES2023 lib.
      "quality/no-array-filter-map": "off",
      // The code adds optional properties with ...(value && { key }).
      "quality/no-conditional-empty-object-spread": "off",
      // Explicit types on lookup tables and exported returns are deliberate contracts.
      "quality/no-known-value-widening": "off",
      // The app uses Solid, not React. React hook rules do not apply.
      "react-hooks/rules-of-hooks": "off",
      // Code points read best ungrouped, as in 0x10ffff.
      "unicorn/numeric-separators-style": [
        "error",
        { hexadecimal: { onlyIfContainsSeparator: true } },
      ],
    },
    overrides: [
      ...(cloudflareLint.overrides ?? []),
      {
        // MapLibre expression and feature-state typings reject valid values.
        files: ["src/map.ts"],
        rules: { "quality/no-chained-type-assertions": "off" },
      },
      {
        // These records hold untrusted JSON (request body, map feature properties) before parsing.
        files: ["worker/api.ts", "src/map.ts"],
        rules: { "quality/no-unsafe-dictionary-type": "off" },
      },
      {
        // settled() wraps actions of any signature and passes their results through.
        files: ["src/campus.ts"],
        rules: { "quality/no-unknown-returns": "off" },
      },
      {
        // The Worker cron logs to Workers Logs.
        files: ["worker/**/*.ts"],
        rules: { "no-console": "off" },
      },
      {
        // The client entry must not wait on hydration before it registers the service worker.
        files: ["src/client.ts"],
        rules: { "unicorn/prefer-top-level-await": "off" },
      },
      {
        // instanceof HTMLElement is the standard way to narrow DOM event targets.
        files: ["src/campus.ts"],
        rules: { "@nkzw/no-instanceof": "off" },
      },
      {
        // HTML spells the meta charset "utf-8", not "utf8".
        files: ["src/routes/__root.tsx"],
        rules: { "unicorn/text-encoding-identifier-case": "off" },
      },
    ],
  },
});
