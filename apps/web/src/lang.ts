/* The app's language in the browser. The messages and the request rules are in @snu-campus-map/campus/i18n. */
import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import {
  LANG_COOKIE,
  LANG_COOKIE_MAX_AGE,
  acceptLang,
  cookieLang,
} from "@snu-campus-map/campus/i18n";
import type { Lang } from "@snu-campus-map/campus/i18n";

/** In the browser without a server render (the offline shell): the cookie, else the browser's language. */
export const browserLang = (): Lang =>
  cookieLang(document.cookie) ?? acceptLang(navigator.languages?.join(",") || navigator.language);

/** The app's language as a signal. `set` also saves the choice and updates the document. */
export function createLang(initial: Lang, onChange?: (lang: Lang) => void) {
  const [lang, setSignal] = createSignal<Lang>(initial);
  const set = (next: Lang) => {
    if (next === lang()) return;
    setSignal(next);
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${LANG_COOKIE_MAX_AGE}; samesite=lax`;
    document.documentElement.lang = next;
    onChange?.(next);
  };
  return [lang as Accessor<Lang>, set] as const;
}
