"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { savePushDeviceAction } from "@/lib/actions/push-devices";
import { t } from "@/lib/i18n";
import { subscribeDevice, unsubscribeDevice } from "@/lib/push/device-client";
import { reconcilePushDevice } from "@/lib/push/reconcile-client";
import { inviteVisible, refuse, snooze } from "@/lib/pwa/invite-schedule";
import { countVisit, invitesEnabled, readInvite, recordInvite, recordInviteShown, writeInvite } from "@/lib/pwa/invite-storage";

// Second step of the invite: once the member opens the app from the home
// screen, one card on Home offers phone alerts. The browser's permission is
// asked only after the tap on "Turn on". "Later" hides it for 14 days (back at
// most twice), "No thanks" for good; the state stays in this browser.

const s = t.pushInvite;

export function PushInvite({ publicKey }: { publicKey: string }) {
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!invitesEnabled()) return;
    countVisit();
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone || !inviteVisible(readInvite("push"), Date.now())) return;
    let active = true;
    void reconcilePushDevice()
      .then((state) => {
        if (!active || state !== "off") return;
        setShow(true);
        void recordInviteShown("push");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!show) return null;

  async function enable() {
    setBusy(true);
    setFailed(false);
    try {
      const outcome = await subscribeDevice(publicKey);
      if ("state" in outcome) {
        // Refused or closed: treat as "later", the settings page explains the rest.
        writeInvite("push", snooze(readInvite("push"), Date.now()));
        recordInvite("push", "later");
        setShow(false);
        return;
      }
      try {
        if (!(await savePushDeviceAction(outcome.subscription)).ok) throw new Error();
      } catch {
        await unsubscribeDevice().catch(() => null);
        setFailed(true);
        return;
      }
      writeInvite("push", refuse(readInvite("push")));
      recordInvite("push", "accepted");
      setDone(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function later() {
    writeInvite("push", snooze(readInvite("push"), Date.now()));
    recordInvite("push", "later");
    setShow(false);
  }

  function never() {
    writeInvite("push", refuse(readInvite("push")));
    recordInvite("push", "never");
    setShow(false);
  }

  return (
    <section className="mt-3.5 rounded-card border border-accent/20 bg-accent-bg py-3.5 px-4.5" data-testid="push-invite">
      <h2 className="text-[15px] font-black tracking-[-0.01em] text-foreground">{s.title}</h2>
      {done ? (
        <p role="status" className="mt-1 text-[14px] leading-[1.45] text-foreground">
          {s.done}{" "}
          <Link href="/profilo/notifiche" className="font-semibold underline">
            {s.link}
          </Link>
        </p>
      ) : (
        <>
          <p className="mt-1 text-[14px] leading-[1.45] text-foreground">{s.body}</p>
          {failed && (
            <p role="alert" className="mt-1 text-[13px] text-destructive">
              {s.error}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="accent" size="sm" disabled={busy} onClick={enable}>
              {s.enable}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={later}>
              {s.later}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={never}>
              {s.never}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
