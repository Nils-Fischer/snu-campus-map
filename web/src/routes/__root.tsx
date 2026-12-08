import { HydrationScript } from "@solidjs/web";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/solid-router";
import { MESSAGES } from "../i18n";
import { initialLang } from "../lang-request";
import styles from "../style.css?url";

export const Route = createRootRoute({
  loader: () => ({ lang: initialLang() }),
  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1.0, viewport-fit=cover" },
      { name: "theme-color", content: "#f2f2f7", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#1c1c1e", media: "(prefers-color-scheme: dark)" },
      { title: MESSAGES[loaderData?.lang ?? "en"].appName },
    ],
    links: [
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://api.mapbox.com", crossOrigin: "anonymous" },
      { rel: "preconnect", href: "https://events.mapbox.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: styles },
    ],
  }),
  component: RootDocument,
});

function RootDocument() {
  const data = Route.useLoaderData();
  return (
    <html lang={data().lang}>
      <head>
        <HydrationScript />
        <HeadContent />
      </head>
      <body>
        <div id="campus-shell">
          <Outlet />
        </div>
        <Scripts />
      </body>
    </html>
  );
}
