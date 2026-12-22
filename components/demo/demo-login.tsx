import Image from "next/image";
import { ClipboardList, Scale, WalletCards } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ShortcutButtons } from "@/app/login/shortcut-buttons";
import type { BrandConfig } from "@/lib/brand/types";
import { t } from "@/lib/i18n";
import { DemoBanner } from "./demo-banner";
import { TourButton } from "./tour-button";

const ICONS = [ClipboardList, Scale, WalletCards];

// The public demo's front door: a visitor has never heard of the app, so it
// says what it is and shows it before asking to choose a profile.
export function DemoLogin({ brand, children }: { brand: BrandConfig; children?: React.ReactNode }) {
  const s = t.demo.login;
  const shot = brand.locale === "it" ? "it" : "en";
  // The same demo in another language, when there is one.
  const other = process.env.DEMO_OTHER_LANGUAGE_URL?.trim();
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col items-center justify-center p-4 sm:p-6 lg:max-w-[1080px]">
      <div className="w-full overflow-hidden rounded-card border border-border bg-card shadow-card">
        <DemoBanner />
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="p-6 lg:self-center lg:p-10">
            <div className="flex items-center gap-3">
              <BrandLogo src={brand.logoUrl} alt="" shortName={brand.shortName} size={44} />
              <span className="min-w-0 text-[17px] font-bold wrap-anywhere text-foreground">{brand.appName}</span>
            </div>
            <h1 className="mt-5 text-[26px] leading-tight font-black text-balance text-foreground lg:text-[32px]">{s.title}</h1>
            <ul className="mt-4 space-y-2.5">
              {s.points.map((point, i) => {
                const Icon = ICONS[i];
                return (
                  <li key={point} className="flex gap-2.5 text-[15px] text-secondary-foreground">
                    <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary-text" />
                    {point}
                  </li>
                );
              })}
            </ul>
            <div className="mt-6">
              <TourButton />
            </div>
            <p className="mt-5 mb-2 text-[13px] text-secondary-foreground">{s.orEnter}</p>
            <ShortcutButtons demo dev={false} />
            {other ? (
              <p className="mt-4 text-[13px]">
                <a href={other} className="inline-flex min-h-11 items-center text-secondary-foreground underline">
                  {s.otherLanguage}
                </a>
              </p>
            ) : null}
          </div>
          <div className="flex items-end justify-center overflow-hidden border-t border-border bg-primary-bg px-6 pt-8 lg:border-t-0 lg:border-l">
            <Image
              src={`/demo/order-${shot}.png`}
              alt={s.screenshotAlt}
              width={780}
              height={1280}
              priority
              sizes="(min-width: 1024px) 360px, 280px"
              className="h-auto w-[280px] rounded-t-3xl border-x border-t border-border lg:w-[360px]"
            />
          </div>
        </div>
      </div>
      {children}
    </main>
  );
}
