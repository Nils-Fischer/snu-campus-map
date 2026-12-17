import { createContext, useContext } from "solid-js";
import type { Place, ViewKey } from "@snu-campus-map/campus/data";
import type { Lang, Messages } from "@snu-campus-map/campus/i18n";
import type { ShortcutHelp } from "./keys";
import type { ExploreSection, ExploreSectionAction, Position } from "@snu-campus-map/campus/places";
import type { UtilityKind, UtilityLayer } from "@snu-campus-map/campus/utilities";

type CampusView = {
  /** The language of the app, and its texts. */
  lang: Lang;
  t: Messages;
  group: ViewKey;
  openOnly: boolean;
  query: string;
  places: Place[];
  sections: ExploreSection[] | null;
  place: Place | undefined;
  selected: string | null;
  now: Date;
  near: boolean;
  here: Position | null;
  count: string;
  emptyMessage: string;
  mapError: string;
  grabLabel: string;
  shortcuts: ShortcutHelp;
  /** True once the app runs in the browser. */
  client: boolean;
  activeLayers: ReadonlySet<UtilityKind>;
  layersOpen: boolean;
  matchingLayers: readonly UtilityLayer[];
  onFocusPlace: (id: string) => void;
  onOpen: (id: string) => void;
  onRelatedPlace: (id: string) => void;
  onClosePlace: () => void;
  onQuery: (text: string) => void;
  onFocusSearch: () => void;
  onFinishSearch: () => void;
  onGroup: (group: ViewKey) => void;
  onOpenOnly: () => void;
  onSectionAction: (action: ExploreSectionAction) => void;
  onNear: () => void;
  onGrab: () => void;
  onGrabKeyDown: (event: KeyboardEvent) => void;
  onToggleLayer: (kind: UtilityKind) => void;
  onClearLayers: () => void;
  onLayersToggle: (event: ToggleEvent) => void;
  onLang: (lang: Lang) => void;
};

export const CampusViewContext = createContext<CampusView>();

export function useCampusView() {
  const view = useContext(CampusViewContext);
  if (!view) throw new Error("Missing campus view state.");
  return view;
}

export function phoneHref(phone: string) {
  return `tel:${phone.replaceAll(/[^\d+]/g, "")}`;
}

export const encodeUrlPart = encodeURIComponent;
