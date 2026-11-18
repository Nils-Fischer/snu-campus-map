import { createContext, useContext } from "solid-js";
import type { Marks, Position } from "./checklist";
import type { GroupKey, Place } from "./data";

export type PlaceListProps = {
  group: GroupKey;
  places: Place[];
  marks: Marks;
  selected: string | null;
  here: Position | null;
  now: Date;
  emptyMessage: string;
  onVisit: (id: string) => void;
  onFavourite: (id: string) => void;
  onOpen: (id: string) => void;
  onFocusPlace: (id: string) => void;
};

export const PlaceListContext = createContext<PlaceListProps>();

export function usePlaceListProps() {
  const props = useContext(PlaceListContext);
  if (!props) throw new Error("PlaceList needs its campus view.");
  return props;
}
