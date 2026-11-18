import { createApp } from "@reactivescript/runtime";
import createPlaceList from "./PlaceList.rx";
import { PlaceListContext, type PlaceListProps } from "./place-list-context";

export function PlaceList(props: PlaceListProps) {
  // TanStack Start owns rendering and hydration. ReactiveScript supplies the view.
  const view = createPlaceList(createApp({ root: null }));
  return <PlaceListContext value={props}>{view()}</PlaceListContext>;
}
