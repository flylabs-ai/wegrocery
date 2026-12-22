// The demo's two languages. The language of a deployment is fixed at build
// time, so each one is its own deployment of the same code and the switch in
// the banner goes from one to the other (DEMO_OTHER_LANGUAGE_URL).
import type { Locale } from "@/lib/brand/types";

const NAMES = { it: "Italiano", en: "English" } as const;

export type DemoLanguage = { code: keyof typeof NAMES; name: string; href: string | null };

/** Both languages, in a fixed order; `href` is null on the one on screen. Null: there is no twin demo. */
export function demoLanguages(locale: Locale, otherUrl: string | undefined): DemoLanguage[] | null {
  if (locale !== "it" && locale !== "en") return null;
  let url: URL;
  try {
    url = new URL(otherUrl?.trim() ?? "");
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return (["it", "en"] as const).map((code) => ({ code, name: NAMES[code], href: code === locale ? null : url.href }));
}
