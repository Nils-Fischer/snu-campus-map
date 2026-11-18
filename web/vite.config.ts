import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    {
      name: "preload-campus-map",
      transformIndexHtml(_, { bundle }) {
        const map = Object.values(bundle ?? {}).find(
          (asset) => asset.type === "chunk" && asset.facadeModuleId?.endsWith("/src/map.ts"),
        );
        if (map) {
          return [
            {
              tag: "link",
              attrs: {
                rel: "modulepreload",
                href: `/${map.fileName}`,
                fetchpriority: "low",
                crossorigin: true,
              },
            },
          ];
        }
      },
    },
  ],
  server: {
    // Run `vp run dev:api` beside `vp dev` for the sync API.
    proxy: { "/api": "http://localhost:8787" },
  },
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
