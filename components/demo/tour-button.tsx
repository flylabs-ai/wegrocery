"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { openTourStep } from "./demo-client";

export function TourButton() {
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    if (await openTourStep(0)) return;
    setBusy(false);
    toast.error(t.demo.failed);
  }
  return (
    <Button block disabled={busy} onClick={start} className="min-h-12 text-[15px]">
      <Play aria-hidden className="size-4" />
      {t.demo.tour.start}
    </Button>
  );
}
