import type { Lang } from "@snu-campus-map/campus/i18n";
import { useLocales } from "expo-localization";

/** Korean when the device's first language is Korean, else English. */
export function useDeviceLang(): Lang {
  const [first] = useLocales();
  return first?.languageCode === "ko" ? "ko" : "en";
}
