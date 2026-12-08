import { createContext, useContext } from "solid-js";
import type {
  ExploreSection,
  ExploreSectionAction,
  Filter,
  Marks,
  Position,
  groupProgress,
} from "./checklist";
import type { Place, ViewKey } from "./data";
import { MESSAGES } from "./i18n";
import type { Lang, Messages } from "./i18n";
import type { ShortcutHelp } from "./keys";
import type { Photo } from "./photos";
import type { Account, Mark, SyncState } from "./store";
import type { UtilityKind, UtilityLayer } from "./utilities";

export type PlacePhotos = { list: readonly Photo[]; busy: number; error: string };
export type GroupProgress = Record<ViewKey, ReturnType<typeof groupProgress>>;

type CampusView = {
  /** The language of the app, and its texts. */
  lang: Lang;
  t: Messages;
  group: ViewKey;
  filter: Filter;
  openOnly: boolean;
  query: string;
  places: Place[];
  sections: ExploreSection[] | null;
  place: Place | undefined;
  selected: string | null;
  marks: Marks;
  now: Date;
  near: boolean;
  here: Position | null;
  count: string;
  emptyMessage: string;
  progress: GroupProgress;
  mapError: string;
  grabLabel: string;
  shortcuts: ShortcutHelp;
  note: string;
  photos: PlacePhotos;
  /** True once the app runs in the browser. */
  client: boolean;
  account: Account | null;
  sync: SyncState;
  profileOpen: boolean;
  accountBusy: boolean;
  accountError: string;
  activeLayers: ReadonlySet<UtilityKind>;
  layersOpen: boolean;
  matchingLayers: readonly UtilityLayer[];
  onVisit: (id: string) => void;
  onFavourite: (id: string) => void;
  onFocusPlace: (id: string) => void;
  onOpen: (id: string) => void;
  onRelatedPlace: (id: string) => void;
  onClosePlace: () => void;
  onQuery: (text: string) => void;
  onFocusSearch: () => void;
  onFinishSearch: () => void;
  onGroup: (group: ViewKey) => void;
  onFilter: (filter: Filter) => void;
  onOpenOnly: () => void;
  onSectionAction: (action: ExploreSectionAction) => void;
  onNear: () => void;
  onGrab: () => void;
  onGrabKeyDown: (event: KeyboardEvent) => void;
  onNote: (text: string) => void;
  onFlushNote: () => void;
  onPickPhotos: () => void;
  onAddPhotos: (input: HTMLInputElement) => void;
  onRemovePhoto: (photo: Photo) => void;
  onProfileToggle: (event: ToggleEvent) => void;
  onSignIn: () => void;
  onSignOut: () => void;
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

export function avatarInitial(account: Account) {
  const [first] = new Intl.Segmenter().segment((account.name || account.email).trim());
  return first?.segment.toUpperCase() ?? "?";
}

const LOCALE: Record<Lang, string> = { en: "en-GB", ko: "ko-KR" };

export function photoDate(at: string, lang: Lang) {
  return new Date(at).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short" });
}

export function phoneHref(phone: string) {
  return `tel:${phone.replaceAll(/[^\d+]/g, "")}`;
}

export const encodeUrlPart = encodeURIComponent;

export function visitPercentage(visited: number, total: number) {
  return Math.round((visited / total) * 100);
}

export function visitLabel(mark: Mark | undefined, lang: Lang) {
  const t = MESSAGES[lang];
  if (mark?.vAt) {
    const date = new Date(mark.vAt).toLocaleDateString(LOCALE[lang], {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return t.visitedDate(date);
  }
  return mark?.v ? t.visited : t.markVisited;
}
