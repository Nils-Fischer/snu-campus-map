import cloudflareLint from "@cloudflare/oxlint-config";
import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  // The campus dataset lives in ../data, outside the web app.
  server: { fs: { allow: [".", "../data"] } },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" }, persistState: { path: "./.wrangler/state" } }),
    tanstackStart(),
    solid({ ssr: true }),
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
        // Mapbox expression and feature-state typings reject valid values.
        files: ["src/map.ts"],
        rules: { "quality/no-chained-type-assertions": "off" },
      },
      {
        // These records hold untrusted JSON (request body, Mapbox feature properties) before parsing.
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
