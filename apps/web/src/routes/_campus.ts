import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { createComponent } from "solid-js";
import { CampusApp } from "../campus";
import { initialLang } from "../lang-request";
import { readHref, placeTitle } from "@snu-campus-map/campus/url";

export const Route = createFileRoute("/_campus")({
  loader: ({ location }) => ({
    view: readHref(location.href),
    now: Date.now(),
    lang: initialLang(),
  }),
  head: ({ loaderData }) => ({
    meta: [{ title: placeTitle(loaderData?.view.place, loaderData?.lang ?? "en") }],
  }),
  component: CampusRoute,
});

function CampusRoute() {
  const router = useRouter();
  const initial = Route.useLoaderData();
  return createComponent(CampusApp, {
    get initial() {
      return initial();
    },
    history: router.history,
  });
}
