"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Globe, Timer } from "lucide-react";
import { Card } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import {
  deadlineShortParts,
  formatDeadlineLong,
  formatShortDay,
  formatTimeLeft,
  pickupShortParts,
} from "@/lib/i18n/deadline";
import { dayOf } from "@/lib/calendar";
import { daysFrom, deadlineDay } from "@/lib/home";
import { supplierBesideTitle } from "@/lib/cycles/supplier-in-title";
import { cn } from "@/lib/utils";

export type CycleHeaderProps = {
  title: string;
  supplierName: string | null;
  /** https only (lib/suppliers/website.ts). */
  supplierWebsite: string | null;
  /** ISO: when orders opened (order_open_at, else the cycle's creation). */
  openedAt: string;
  /** ISO, or null for a cycle with no deadline. */
  orderCloseAt: string | null;
  pickups: { date: string; endTime: string | null }[];
  /** "Ritiro da confermare". */
  pickupTentative: boolean;
  /** ISO: the server's clock when the page was rendered, so a wrong device clock never lies. */
  serverNow: string;
  /** Called once when the deadline passes with the page open. */
  onClosed?: () => void;
};

const MINUTE_MS = 60_000;

/**
 * The server's "now", ticking once a minute on the minute (never seconds),
 * paused while the tab is hidden and caught up when it comes back. The first
 * render uses the server's own clock, so the text does not jump on hydration.
 */
function useServerNow(serverNow: string): number {
  const initial = Date.parse(serverNow);
  const [now, setNow] = useState(initial);
  const skew = useRef<number | null>(null);

  useEffect(() => {
    // Measured once, at the first effect: how far the device's clock is off.
    if (skew.current === null) skew.current = initial - Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => Date.now() + (skew.current ?? 0);
    const tick = () => {
      const at = read();
      setNow(at);
      timer = setTimeout(tick, MINUTE_MS - (at % MINUTE_MS) + 50);
    };
    const onVisibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [initial]);

  return now;
}

// The order page's cycle card: who (the title, the supplier unless the title
// already names it, the producer's website), when (three steps: opened,
// closes, pickup) and how long is left (a strip that grows more precise and
// turns red on the last day, like Home's card). Dates go through
// lib/i18n/deadline.ts only.
export function CycleHeader({
  title,
  supplierName,
  supplierWebsite,
  openedAt,
  orderCloseAt,
  pickups,
  pickupTentative,
  serverNow,
  onClosed,
}: CycleHeaderProps) {
  const h = t.order.header;
  const now = useServerNow(serverNow);
  const closeAt = orderCloseAt ? new Date(orderCloseAt) : null;
  const leftMs = closeAt ? closeAt.getTime() - now : null;
  const closed = leftMs !== null && leftMs <= 0;
  const lastDay = closeAt !== null && !closed && daysFrom(dayOf(new Date(now)), deadlineDay(closeAt)) <= 0;

  const notified = useRef(false);
  useEffect(() => {
    if (closed && !notified.current) {
      notified.current = true;
      onClosed?.();
    }
  }, [closed, onClosed]);

  const supplier = supplierBesideTitle(title, supplierName);
  const close = closeAt ? deadlineShortParts(closeAt) : null;
  const [first, second] = pickups;
  const pickup = first ? pickupShortParts(first.date, first.endTime) : null;
  const pickup2 = second ? pickupShortParts(second.date, second.endTime) : null;
  const timeLeft = leftMs !== null ? formatTimeLeft(leftMs) : null;
  // The last hour and the close are told once to a screen reader, never every minute.
  const announce = closed ? h.closedNow : leftMs !== null && leftMs <= 60 * MINUTE_MS ? timeLeft : null;

  return (
    <Card className={cn("mt-3 overflow-hidden shadow-card", lastDay && "border-destructive/30")}>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-center">
        <div className="px-4 pb-3 pt-3.5 lg:py-4">
          <h2 className="break-words text-[16px] font-extrabold leading-snug tracking-[-0.01em] text-foreground lg:text-[18px]">
            {title}
          </h2>
          {(supplier || supplierWebsite) && (
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[14px] text-secondary-foreground">
              {supplier && <span>{supplier}</span>}
              {supplier && supplierWebsite && <span aria-hidden>·</span>}
              {supplierWebsite && (
                <a
                  href={supplierWebsite}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-(--control-h) items-center gap-1 font-semibold text-accent-text underline underline-offset-[3px]"
                >
                  {!supplier && <Globe aria-hidden className="size-4 shrink-0" strokeWidth={2.25} />}
                  {supplier ? h.site : h.supplierSite}
                  <ExternalLink aria-hidden className="size-3.5 shrink-0" strokeWidth={2.25} />
                  <span className="sr-only"> {h.newTab}</span>
                </a>
              )}
            </p>
          )}
        </div>

        <ol
          aria-label={h.stepsAria}
          className="relative grid grid-cols-3 border-t border-border px-2 py-3 lg:border-l lg:border-t-0 lg:py-4"
        >
          {/* The line between the dots: done up to the current step. */}
          <span aria-hidden className="absolute left-[16.67%] right-[16.67%] top-[21px] h-0.5 bg-border lg:top-[25px]" />
          <span
            aria-hidden
            className={cn("absolute left-[16.67%] top-[21px] h-0.5 bg-accent lg:top-[25px]", closed ? "right-[16.67%]" : "right-1/2")}
          />
          <Step state="done" label={h.opened} day={formatShortDay(openedAt)} />
          <Step
            state={closed ? "done" : "now"}
            urgent={lastDay}
            label={closed ? h.closed : h.closes}
            day={close ? (lastDay ? h.today : close.day) : h.noClose}
            time={close?.time}
            muted={!close}
          />
          <Step
            state="next"
            label={h.pickup}
            day={pickup ? pickup.day : h.pickupTbd}
            time={pickup?.time ?? undefined}
            extra={pickup2 ? h.pickupOr(pickup2.day) : undefined}
            badge={pickup && pickupTentative ? h.pickupTentative : undefined}
            muted={!pickup}
          />
        </ol>
      </div>

      {closeAt && (
        <div
          className={cn(
            "flex items-center justify-between gap-2 border-t px-4 py-2.5 text-[15px] font-bold tabular-nums",
            closed
              ? "border-border bg-tint/[0.04] text-foreground"
              : lastDay
                ? "border-destructive/25 bg-danger-bg text-destructive"
                : "border-accent/30 bg-accent-bg text-accent-text",
          )}
        >
          {closed ? (
            <>
              <span>{h.closedNow}</span>
              <Link href="/" className="inline-flex min-h-11 items-center text-[14px] font-semibold underline">
                {h.goHome}
              </Link>
            </>
          ) : (
            <>
              <span role="timer" aria-live="off" aria-atomic="true" className="inline-flex items-center gap-1.5">
                <Timer aria-hidden className="size-4 shrink-0" strokeWidth={2.5} />
                <span aria-hidden>{timeLeft}</span>
                <span className="sr-only">{formatDeadlineLong(closeAt)}</span>
              </span>
              {lastDay ? (
                <span className="text-[13px] font-semibold">{t.home.lastDay}</span>
              ) : (
                <span className="hidden text-[13px] font-medium lg:inline">{formatDeadlineLong(closeAt)}</span>
              )}
            </>
          )}
          <span role="status" aria-live="polite" className="sr-only">
            {announce}
          </span>
        </div>
      )}
    </Card>
  );
}

function Step({
  state,
  urgent = false,
  label,
  day,
  time,
  extra,
  badge,
  muted = false,
}: {
  state: "done" | "now" | "next";
  urgent?: boolean;
  label: string;
  day: string;
  time?: string;
  extra?: string;
  badge?: string;
  muted?: boolean;
}) {
  return (
    <li className="relative flex flex-col items-center px-1 text-center" aria-current={state === "now" ? "step" : undefined}>
      <span
        aria-hidden
        className={cn(
          "relative z-[1] mb-1.5 flex size-[18px] items-center justify-center rounded-full",
          state === "done" && "bg-accent text-accent-foreground",
          state === "now" && (urgent ? "border-[3px] border-destructive bg-card" : "border-[3px] border-accent bg-card"),
          state === "next" && "border-2 border-input bg-card",
        )}
      >
        {state === "done" && <Check className="size-3" strokeWidth={3.5} />}
      </span>
      <span className="label-caps text-label text-secondary-foreground">{label}</span>
      <span
        className={cn(
          "mt-0.5 text-[14px] tabular-nums",
          muted ? "text-secondary-foreground" : state === "done" ? "text-secondary-foreground" : "font-bold",
          !muted && state === "now" && (urgent ? "text-destructive" : "text-foreground"),
          !muted && state === "next" && "text-foreground",
        )}
      >
        {day}
      </span>
      {time && <span className="text-[13px] tabular-nums text-secondary-foreground">{time}</span>}
      {extra && <span className="text-[13px] tabular-nums text-secondary-foreground">{extra}</span>}
      {badge && (
        <span className="mt-1 rounded-full border border-primary-mid bg-primary-bg px-2 py-px text-label font-semibold text-primary-text">
          {badge}
        </span>
      )}
    </li>
  );
}
