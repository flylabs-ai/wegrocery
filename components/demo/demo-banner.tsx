import { getDemoBrand } from "@/lib/brand/get-brand";
import { t } from "@/lib/i18n";
import { DemoBrandButton } from "./demo-brand-button";

export async function DemoBanner() {
  if (process.env.DEMO_MODE !== "true") return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 border-b border-primary-mid bg-primary-bg px-4 pt-2 pb-1 text-center text-xs font-medium text-foreground sm:pt-1">
      <span>{t.demo.banner}</span>
      <DemoBrandButton current={await getDemoBrand()} className="inline-flex min-h-6 items-center font-semibold text-primary-text underline pointer-coarse:min-h-11" />
    </div>
  );
}
