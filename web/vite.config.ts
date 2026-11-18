import { defineConfig } from "vite-plus";

export default defineConfig({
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
