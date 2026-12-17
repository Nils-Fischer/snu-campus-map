import cloudflareLint from "@cloudflare/oxlint-config";
import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix --no-error-on-unmatched-pattern",
  },
  fmt: {
    // The dataset keeps one record per line. `vp run data:format` writes that form.
    ignorePatterns: ["packages/data/*.json", "apps/web/src/routeTree.gen.ts"],
  },
  lint: {
    ...cloudflareLint,
    // TanStack Router generates this file.
    ignorePatterns: [...(cloudflareLint.ignorePatterns ?? []), "apps/web/src/routeTree.gen.ts"],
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
      // The web app uses Solid, not React. React hook rules do not apply there.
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
        files: ["apps/web/src/map.ts"],
        rules: { "quality/no-chained-type-assertions": "off" },
      },
      {
        // Map feature properties use a plain dictionary before MapLibre serializes them.
        files: ["apps/web/src/map.ts"],
        rules: { "quality/no-unsafe-dictionary-type": "off" },
      },
      {
        // settled() wraps actions of any signature and passes their results through.
        files: ["apps/web/src/campus.ts"],
        rules: { "quality/no-unknown-returns": "off" },
      },
      {
        // The Worker cron logs to Workers Logs. Scripts talk to the person who runs them.
        files: ["apps/web/worker/**/*.ts", "apps/*/scripts/**", "packages/*/scripts/**"],
        rules: { "no-console": "off" },
      },
      {
        // The client entry must not wait on hydration before it registers the service worker.
        files: ["apps/web/src/client.ts"],
        rules: { "unicorn/prefer-top-level-await": "off" },
      },
      {
        // instanceof HTMLElement is the standard way to narrow DOM event targets.
        files: ["apps/web/src/campus.ts"],
        rules: { "@nkzw/no-instanceof": "off" },
      },
      {
        // HTML spells the meta charset "utf-8", not "utf8".
        files: ["apps/web/src/routes/__root.tsx"],
        rules: { "unicorn/text-encoding-identifier-case": "off" },
      },
    ],
  },
  run: {
    cache: {
      scripts: false,
      tasks: true,
    },
  },
});
