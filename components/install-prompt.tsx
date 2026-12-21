"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { installHint } from "@/lib/pwa/install-hint";
import { inviteVisible, refuse, snooze } from "@/lib/pwa/invite-schedule";
import { countVisit, invitesEnabled, readInvite, recordInvite, recordInviteShown, writeInvite } from "@/lib/pwa/invite-storage";
import { INSTALL_PROMPT_STATE_EVENT, subscribeInstallPromptState } from "@/lib/pwa/install-prompt-store";

// Invites a member on a phone to add the app to the home screen: the
// browser's own dialog where there is one (Android), the share-sheet steps on
// iPhone. Hidden once installed. It waits for the second visit, "Not now" hides
// it for 14 days (back at most twice) and "Not interested" for good; the state
// stays in this browser only (lib/pwa/invite-schedule.ts). `inDialog` is the
// same invite as a row in the "Order sent" sheet, where the intent is high, so
// it does not wait for a second visit.

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// One string, so the snapshot stays equal between renders.
function readBrowser(minVisits: number): string {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return JSON.stringify([navigator.userAgent, navigator.maxTouchPoints, standalone, inviteVisible(readInvite("install"), Date.now(), minVisits)]);
}

function hintFor(browser: string, canPrompt: boolean) {
  const [userAgent, maxTouchPoints, standalone, visible] = JSON.parse(browser) as [string, number, boolean, boolean];
  return installHint({ userAgent, maxTouchPoints, standalone, dismissed: !visible, canPrompt });
}

const subscribeBrowser = (callback: () => void) => subscribeInstallPromptState(window, callback);

export function InstallPrompt({ inDialog = false }: { inDialog?: boolean }) {
  const browser = useSyncExternalStore(subscribeBrowser, () => readBrowser(inDialog ? 1 : 2), () => null);
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    countVisit();
    window.dispatchEvent(new Event(INSTALL_PROMPT_STATE_EVENT));
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallEvent);
    };
    const onInstalled = () => setClosed(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const hint = browser && !closed && invitesEnabled() ? hintFor(browser, prompt !== null) : null;
  const shown = hint !== null;
  useEffect(() => {
    if (shown) void recordInviteShown("install");
  }, [shown]);

  if (!hint) return null;

  function later() {
    writeInvite("install", snooze(readInvite("install"), Date.now()));
    recordInvite("install", "later");
    setClosed(true);
  }

  function never() {
    writeInvite("install", refuse(readInvite("install")));
    recordInvite("install", "never");
    setClosed(true);
  }

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    setPrompt(null);
    if (outcome !== "accepted") return;
    recordInvite("install", "accepted");
    setClosed(true);
  }

  return (
    <section className={`${inDialog ? "mt-4 text-left" : "mt-3.5"} rounded-card border border-accent/20 bg-accent-bg py-3.5 px-4.5`}>
      <h2 className="text-[15px] font-black tracking-[-0.01em] text-foreground">{t.install.title}</h2>
      <p className="mt-1 text-[14px] leading-[1.45] text-foreground">
        {hint === "prompt" ? t.install.promptBody : t.install.iosBody}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {hint === "prompt" && (
          <Button type="button" variant="accent" size="sm" onClick={install}>
            {t.install.installButton}
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={later}>
          {t.install.dismiss}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={never}>
          {t.install.never}
        </Button>
      </div>
    </section>
  );
}
