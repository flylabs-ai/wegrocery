"use client";

import { X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { toast } from "@/components/app-ui/toast";
import { Button, buttonVariants } from "@/components/ui/button";
import { FLYLABS_PRODUCT_SLUG } from "@/lib/brand/flylabs";
import { flylabsHref } from "@/components/by-flylabs";
import { brand } from "@/lib/brand";
import { onTourPage, parseTourPlace, TOUR_STEPS } from "@/lib/demo/tour";
import { t } from "@/lib/i18n";
import { openTourStep, readTourRaw, storeTour } from "./demo-client";

const never = () => () => {};

// The guided walk's card, on top of every page of the demo while it is on:
// what to look at here, and the button to the next step.
export function DemoTour() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  // usePathname re-renders on navigation, so the snapshot is read again.
  const place = parseTourPlace(useSyncExternalStore(never, readTourRaw, () => null));
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (place === null || closed) return null;

  const { step, href } = place;
  const s = t.demo.tour;
  const text = s.steps[step];
  const last = step === TOUR_STEPS.length - 1;
  const here = onTourPage(href, pathname, search);

  function close() {
    storeTour(null);
    setClosed(true);
  }
  async function go(to: number) {
    setBusy(true);
    if (await openTourStep(to)) return;
    setBusy(false);
    toast.error(t.demo.failed);
  }

  return (
    <section aria-label={s.start} className="mb-4 rounded-card border border-primary-mid bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <p className="text-label font-semibold text-primary-text">
          {s.progress(step + 1, TOUR_STEPS.length)} · {TOUR_STEPS[step].profile === "admin" ? s.asAdmin : s.asMember}
        </p>
        <button type="button" onClick={close} aria-label={s.close} className="hit-44 text-muted-foreground hover:text-foreground">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <h2 className="mt-1 text-[16px] font-bold text-foreground">{text.title}</h2>
      <p className="mt-1 max-w-prose text-[14px] text-secondary-foreground">{text.body}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!here && (
          <Button variant="outline" disabled={busy} onClick={() => go(step)}>
            {s.backToPage}
          </Button>
        )}
        {last ? (
          <>
            <a href={flylabsHref(brand.locale, FLYLABS_PRODUCT_SLUG)} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>
              {s.learnMore}
            </a>
            <Button variant="outline" onClick={close}>
              {s.explore}
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => go(step + 1)}>
            {s.next}
          </Button>
        )}
      </div>
    </section>
  );
}
