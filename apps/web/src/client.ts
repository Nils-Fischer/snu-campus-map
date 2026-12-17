import { hydrate, render } from "@solidjs/web";
import { createComponent } from "solid-js";
import { hydrateStart, StartClient } from "@tanstack/solid-start/client";
import { CampusApp } from "./campus";
import { browserLang } from "./lang";
import { getRouter } from "./router";
import { placeTitle, readHref } from "@snu-campus-map/campus/url";

if (document.documentElement.hasAttribute("data-offline-shell")) {
  const root = document.getElementById("campus-shell");
  if (!root) throw new Error("The offline shell has no #campus-shell.");
  const router = getRouter();
  const lang = browserLang();
  const initial = { view: readHref(router.history.location.href), now: Date.now(), lang };
  document.documentElement.lang = lang;
  document.title = placeTitle(initial.view.place, lang);
  root.replaceChildren();
  render(() => createComponent(CampusApp, { initial, history: router.history }), root);
} else {
  void hydrateStart().then((router) => {
    hydrate(() => createComponent(StartClient, { router }), document);
  });
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const worker = new URL("/offline.js", location.href);
  worker.searchParams.set("entry", new URL(import.meta.url).pathname);
  void navigator.serviceWorker.register(worker).catch(() => {
    // The site still works online when service workers are unavailable.
  });
}
