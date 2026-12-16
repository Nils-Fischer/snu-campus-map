/* The language of the first render. On the server: the `lang` cookie, else Accept-Language.
   In the browser (a client-side route load): the same cookie, else the browser's language. */
import { createIsomorphicFn } from "@tanstack/solid-start";
import { getRequestHeader } from "@tanstack/solid-start/server";
import { browserLang, requestLang } from "./i18n";
import type { Lang } from "./i18n";

export const initialLang = createIsomorphicFn()
  .server((): Lang => requestLang(getRequestHeader("cookie"), getRequestHeader("accept-language")))
  .client((): Lang => browserLang());
