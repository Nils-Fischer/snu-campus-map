import {
  count,
  createCollection,
  createLiveQueryCollection,
  eq,
  localOnlyCollectionOptions,
} from "@tanstack/db";
import { distanceMetres, kindLabel, PLACES, type GroupKey } from "./data";
import type { MarkStore } from "./store";

export type Filter = "all" | "todo" | "done" | "fav";
type View = {
  group: GroupKey;
  filter: Filter;
  query: string;
  here: { lat: number; lon: number } | null;
};

const places = createCollection(
  localOnlyCollectionOptions({
    getKey: (p) => p.id,
    initialData: PLACES.map((p, order) => ({
      ...p,
      order,
      view: "checklist",
      search: [p.name, p.ko, p.en, p.n, p.n && `${p.n}동`, kindLabel(p)]
        .filter(Boolean)
        .join("\n")
        .toLowerCase(),
    })),
  }),
);

export function checklistQueries(marks: MarkStore["marks"], initial: View) {
  const view = createCollection(
    localOnlyCollectionOptions({
      getKey: (row) => row.id,
      initialData: [{ id: "checklist", ...initial }],
    }),
  );

  const visible = createLiveQueryCollection((q) =>
    q
      .from({ place: places })
      .innerJoin({ view }, ({ place, view }) => eq(place.view, view.id))
      .leftJoin({ mark: marks }, ({ place, mark }) => eq(place.id, mark.id))
      .fn.where(
        ({ place, view, mark }) =>
          place.group === view.group &&
          (view.filter !== "todo" || !mark?.v) &&
          (view.filter !== "done" || Boolean(mark?.v)) &&
          (view.filter !== "fav" || Boolean(mark?.s)) &&
          (!view.query ||
            place.search.includes(view.query) ||
            Boolean(mark?.note?.toLowerCase().includes(view.query))),
      )
      .fn.select(({ place, view, mark }) => ({
        id: place.id,
        order: place.order,
        metres: view.here ? distanceMetres(view.here.lat, view.here.lon, place.lat, place.lon) : 0,
        near: Boolean(view.here),
        v: mark?.v,
        s: mark?.s,
      }))
      .orderBy(({ $selected }) => $selected.metres)
      .orderBy(({ $selected }) => $selected.order),
  );

  const progress = createLiveQueryCollection((q) =>
    q
      .from({ place: places })
      .leftJoin({ mark: marks }, ({ place, mark }) => eq(place.id, mark.id))
      .groupBy(({ place }) => place.group)
      .select(({ place, mark }) => ({
        group: place.group,
        total: count(place.id),
        visited: count(mark.v),
        stars: count(mark.s),
      })),
  );

  const visited = createLiveQueryCollection((q) =>
    q
      .from({ mark: marks })
      .where(({ mark }) => eq(mark.v, true))
      .select(({ mark }) => ({ id: mark.id })),
  );

  return {
    visible,
    progress,
    visited,
    setView: (next: View) => {
      view.update("checklist", (draft) => {
        Object.assign(draft, next);
      });
    },
  };
}
