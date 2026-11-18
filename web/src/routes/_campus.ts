import { createFileRoute, useRouter } from "@tanstack/solid-router";
import { createComponent } from "solid-js";
import { CampusApp } from "../campus";
import { readHref, placeTitle } from "../url";

export const Route = createFileRoute("/_campus")({
  loader: ({ location }) => ({ view: readHref(location.href), now: Date.now() }),
  head: ({ loaderData }) => ({ meta: [{ title: placeTitle(loaderData?.view.place) }] }),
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
