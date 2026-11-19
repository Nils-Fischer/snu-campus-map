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
        while (pending.length) {
          const name = pending.pop()!;
          if (assets.has(name)) continue;
          assets.add(name);
          const file = bundle[name];
          if (file?.type === "chunk") {
            pending.push(
              ...file.imports,
              ...file.viteMetadata.importedCss,
              ...file.viteMetadata.importedAssets,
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
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
