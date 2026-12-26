import { brand } from "@/lib/brand";
import { getDemoBrand } from "@/lib/brand/get-brand";
import { demoLanguages } from "@/lib/demo/language";
import { t } from "@/lib/i18n";
import { DemoBrandButton } from "./demo-brand-button";

// 44 px for a finger both ways (Playbook 2.6): "Italiano" is 42 px wide on its own.
const LINK = "inline-flex min-h-6 items-center justify-center font-semibold text-primary-text underline pointer-coarse:min-h-11 pointer-coarse:min-w-11";

export async function DemoBanner() {
  if (process.env.DEMO_MODE !== "true") return null;
  const languages = demoLanguages(brand.locale, process.env.DEMO_OTHER_LANGUAGE_URL);
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 border-b border-primary-mid bg-primary-bg px-4 pt-2 pb-1 text-center text-xs font-medium text-foreground sm:pt-1">
      <span>{t.demo.banner}</span>
      <DemoBrandButton current={await getDemoBrand()} className={LINK} />
      {languages && (
        <nav aria-label={t.demo.language} className="flex items-center gap-x-3">
          {languages.map((l) =>
            l.href ? (
              <a key={l.code} href={l.href} lang={l.code} hrefLang={l.code} className={LINK}>
                {l.name}
              </a>
            ) : (
              <span key={l.code} aria-current="true" className="font-semibold">
                {l.name}
              </span>
            ),
          )}
        </nav>
      )}
    </div>
  );
}
