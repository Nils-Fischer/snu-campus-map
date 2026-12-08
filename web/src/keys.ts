/* Keyboard shortcuts. One table registers the hotkeys and also fills the "?" help dialog.
   TanStack Hotkeys skips single keys while you type in a field, and matches by key position
   when the layout types other letters, so J also works with a Korean layout (ㅓ). */
import { formatForDisplay, getHotkeyManager } from "@tanstack/hotkeys";
import type {
  Hotkey,
  HotkeyCallback,
  HotkeyOptions,
  HotkeyRegistrationHandle,
  RegisterableHotkey,
  RegisterableHotkeySequence,
} from "@tanstack/hotkeys";
import type { Filter } from "./checklist";
import type { ViewKey } from "./data";
import { MESSAGES } from "./i18n";
import type { Lang, Messages } from "./i18n";

type KeyName = keyof Messages["keys"];

type KeyActions = {
  focusSearch: (text?: string) => void;
  focusListSearch: () => void;
  escape: () => void;
  step: (delta: 1 | -1) => void;
  jump: (edge: "start" | "end") => void;
  stepCafe: (delta: 1 | -1) => void;
  openParentBuilding: () => void;
  open: () => void;
  closePlace: () => void;
  undo: () => void;
  toggleVisit: () => void;
  toggleFavourite: () => void;
  focusNote: () => void;
  stepGroup: (delta: 1 | -1) => void;
  goGroup: (index: number) => void;
  setFilter: (filter: Filter) => void;
  toggleNear: () => void;
  toggleMapFocus: () => void;
  center: () => void;
  locate: () => void;
};

type Shortcut = {
  keys: RegisterableHotkey[];
  /** Text for the help dialog, when the keys are too many to list. */
  label?: string;
  /** The shortcut's name in the help dialog: a text key, or a place group. */
  name: KeyName | { group: ViewKey };
  run: HotkeyCallback;
  options?: HotkeyOptions;
};

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

function table(
  a: KeyActions,
  help: HTMLDialogElement,
  groups: readonly ViewKey[],
): [KeyName, Shortcut[]][] {
  return [
    [
      "search",
      [
        { keys: ["/", "Mod+K"], name: "focusSearch", run: () => a.focusSearch() },
        { keys: ["I"], name: "focusListSearch", run: a.focusListSearch },
        {
          // In the search field or a note, ⌘F opens the browser's own find.
          keys: ["Mod+F"],
          name: "findAgain",
          run: () => a.focusSearch(),
          options: { ignoreInputs: true },
        },
        {
          keys: [...DIGITS],
          label: "0 – 9",
          name: "findNumber",
          run: (e) => a.focusSearch(e.key),
        },
      ],
    ],
    [
      "places",
      [
        { keys: ["J", "ArrowDown"], name: "next", run: () => a.step(1) },
        { keys: ["K", "ArrowUp"], name: "previous", run: () => a.step(-1) },
        { keys: [["G", "G"]], name: "first", run: () => a.jump("start") },
        { keys: ["Shift+G"], name: "last", run: () => a.jump("end") },
        { keys: ["Enter", "O"], name: "open", run: a.open },
        { keys: ["W"], name: "nextCafe", run: () => a.stepCafe(1) },
        { keys: ["B"], name: "previousCafe", run: () => a.stepCafe(-1) },
        { keys: ["P"], name: "parent", run: a.openParentBuilding },
        { keys: ["ArrowLeft", "Backspace"], name: "back", run: a.closePlace },
        { keys: ["U"], name: "undo", run: a.undo },
        { keys: ["Escape"], name: "escape", run: a.escape },
        { keys: ["Mod+Enter"], name: "visit", run: a.toggleVisit },
        { keys: ["F"], name: "favourite", run: a.toggleFavourite },
        { keys: ["N"], name: "note", run: a.focusNote },
      ],
    ],
    [
      "groups",
      [
        { keys: ["L"], name: "nextGroup", run: () => a.stepGroup(1) },
        { keys: ["H"], name: "previousGroup", run: () => a.stepGroup(-1) },
        // Shift and a digit, because the digits alone search by building number.
        ...groups.slice(0, 9).map((group, i): Shortcut => ({
          keys: [`Shift+${i + 1}` as Hotkey],
          name: { group },
          run: () => a.goGroup(i),
        })),
      ],
    ],
    [
      "filter",
      [
        { keys: [["G", "A"]], name: "showAll", run: () => a.setFilter("all") },
        { keys: [["G", "T"]], name: "showTodo", run: () => a.setFilter("todo") },
        { keys: [["G", "V"]], name: "showDone", run: () => a.setFilter("done") },
        { keys: [["G", "F"]], name: "showFav", run: () => a.setFilter("fav") },
        { keys: [["G", "N"]], name: "near", run: a.toggleNear },
      ],
    ],
    [
      "map",
      [
        { keys: ["M"], name: "mapFocus", run: a.toggleMapFocus },
        { keys: ["C"], name: "center", run: a.center },
        { keys: ["Shift+C"], name: "locate", run: a.locate },
      ],
    ],
    ["help", [{ keys: ["?"], name: "shortcuts", run: () => openModal(help) }]],
  ];
}

/** Open a modal dialog. While it is open, only its own keys work. */
// Array.isArray narrows a readonly array to any[].
function isSequence(key: RegisterableHotkey): key is RegisterableHotkeySequence {
  return Array.isArray(key);
}

function openModal(dialog: HTMLDialogElement) {
  if (dialog.open) return;
  const release = getHotkeyManager().activateScope(`dialog:${dialog.id}`, { exclusive: true });
  dialog.addEventListener("close", release, { once: true });
  dialog.showModal();
}

/** Turn off the app's shortcuts while a popover is open. Call the result to turn them on. */
export function holdKeys(scope: string): () => void {
  return getHotkeyManager().activateScope(scope, { exclusive: true });
}

export function bindKeys(
  actions: KeyActions,
  search: HTMLInputElement,
  help: HTMLDialogElement,
  groups: readonly ViewKey[],
) {
  const manager = getHotkeyManager();
  const sections = table(actions, help, groups);
  const handles: HotkeyRegistrationHandle[] = [];
  for (const [group, shortcuts] of sections)
    for (const { keys, name, run, options } of shortcuts)
      for (const key of keys)
        handles.push(
          manager.register(key, run, {
            ...options,
            meta: { name: typeof name === "string" ? name : name.group, group },
          }),
        );

  // In the search field, Escape clears the text first, then leaves the field.
  handles.push(
    manager.register(
      "Escape",
      () => {
        if (search.value) {
          search.value = "";
          search.dispatchEvent(new Event("input", { bubbles: true }));
        } else search.blur();
      },
      { target: search },
    ),
  );

  return {
    shortcuts: sections.map(([group, shortcuts]) => ({
      group,
      shortcuts: shortcuts.map(({ keys, label, name }) => ({
        name,
        alternatives: label
          ? [{ index: 0, steps: [label] }]
          : keys.map((key, index) => ({
              index,
              steps: (isSequence(key) ? key : [key]).map((step) => formatForDisplay(step)),
            })),
      })),
    })),
    dispose() {
      if (help.open) help.close();
      for (const handle of handles) handle.unregister();
    },
  };
}

export type ShortcutTable = ReturnType<typeof bindKeys>["shortcuts"];

/** The shortcut table with its names in the language, for the help dialog. */
export function shortcutHelp(sections: ShortcutTable, lang: Lang) {
  const t = MESSAGES[lang];
  return sections.map(({ group, shortcuts }) => ({
    group: t.keys[group],
    shortcuts: shortcuts.map(({ name, alternatives }) => ({
      name: typeof name === "string" ? t.keys[name] : t.group[name.group],
      alternatives,
    })),
  }));
}

export type ShortcutHelp = ReturnType<typeof shortcutHelp>;
