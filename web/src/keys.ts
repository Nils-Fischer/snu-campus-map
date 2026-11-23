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
  name: string;
  run: HotkeyCallback;
  options?: HotkeyOptions;
};

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

function table(
  a: KeyActions,
  help: HTMLDialogElement,
  groups: readonly string[],
): [string, Shortcut[]][] {
  return [
    [
      "Search",
      [
        { keys: ["/", "Mod+K"], name: "Search", run: () => a.focusSearch() },
        { keys: ["I"], name: "Focus search from the list", run: a.focusListSearch },
        {
          // In the search field or a note, ⌘F opens the browser's own find.
          keys: ["Mod+F"],
          name: "Search (again for the browser's find)",
          run: () => a.focusSearch(),
          options: { ignoreInputs: true },
        },
        {
          keys: [...DIGITS],
          label: "0 – 9",
          name: "Find a building by number",
          run: (e) => a.focusSearch(e.key),
        },
      ],
    ],
    [
      "Places",
      [
        { keys: ["J", "ArrowDown"], name: "Next place", run: () => a.step(1) },
        { keys: ["K", "ArrowUp"], name: "Previous place", run: () => a.step(-1) },
        { keys: [["G", "G"]], name: "First place", run: () => a.jump("start") },
        { keys: ["Shift+G"], name: "Last place", run: () => a.jump("end") },
        { keys: ["Enter", "O"], name: "Open place", run: a.open },
        { keys: ["W"], name: "Next café in building", run: () => a.stepCafe(1) },
        { keys: ["B"], name: "Previous café in building", run: () => a.stepCafe(-1) },
        { keys: ["P"], name: "Open parent building", run: a.openParentBuilding },
        { keys: ["ArrowLeft", "Backspace"], name: "Back to the list", run: a.closePlace },
        { keys: ["U"], name: "Undo view change", run: a.undo },
        { keys: ["Escape"], name: "Close, or clear the search", run: a.escape },
        { keys: ["Mod+Enter"], name: "Mark visited", run: a.toggleVisit },
        { keys: ["F"], name: "Favourite", run: a.toggleFavourite },
        { keys: ["N"], name: "Write a note", run: a.focusNote },
      ],
    ],
    [
      "Groups",
      [
        { keys: ["L"], name: "Next group", run: () => a.stepGroup(1) },
        { keys: ["H"], name: "Previous group", run: () => a.stepGroup(-1) },
        // Shift and a digit, because the digits alone search by building number.
        ...groups.slice(0, 9).map((name, i): Shortcut => ({
          keys: [`Shift+${i + 1}` as Hotkey],
          name,
          run: () => a.goGroup(i),
        })),
      ],
    ],
    [
      "Filter",
      [
        { keys: [["G", "A"]], name: "Show all", run: () => a.setFilter("all") },
        { keys: [["G", "T"]], name: "Show to visit", run: () => a.setFilter("todo") },
        { keys: [["G", "V"]], name: "Show visited", run: () => a.setFilter("done") },
        { keys: [["G", "F"]], name: "Show favourites", run: () => a.setFilter("fav") },
        { keys: [["G", "N"]], name: "Nearest first", run: a.toggleNear },
      ],
    ],
    [
      "Map",
      [
        { keys: ["M"], name: "Move focus to the map and back", run: a.toggleMapFocus },
        { keys: ["C"], name: "Center on the place", run: a.center },
        { keys: ["Shift+C"], name: "Show my location", run: a.locate },
      ],
    ],
    ["Help", [{ keys: ["?"], name: "Keyboard shortcuts", run: () => openModal(help) }]],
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
  groups: readonly string[],
) {
  const manager = getHotkeyManager();
  const sections = table(actions, help, groups);
  const handles: HotkeyRegistrationHandle[] = [];
  for (const [group, shortcuts] of sections)
    for (const { keys, name, run, options } of shortcuts)
      for (const key of keys)
        handles.push(manager.register(key, run, { ...options, meta: { name, group } }));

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

export type ShortcutHelp = ReturnType<typeof bindKeys>["shortcuts"];
