"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

// Impostazioni, Tecniche: a copy of everything the group owns
// (app/api/admin/export). Fetched, not a plain form: a refusal shows here
// instead of on a blank page, also in the app installed on a phone.
export function DataExportCard() {
  const s = t.admin.settings.dataExport;
  const [isPending, setPending] = useState(false);

  async function handleExport() {
    setPending(true);
    try {
      const response = await fetch("/api/admin/export", { method: "POST" });
      if (response.headers.get("content-type") !== "application/zip") {
        const refusal = (await response.json().catch(() => null)) as { error?: string } | null;
        toast.error(refusal?.error ?? s.errors.failed);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "export.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Later: Safari still reads the address after the click.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success(s.done);
    } catch {
      toast.error(s.errors.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="text-[13px] font-bold text-foreground">{s.title}</h3>
      <p className="mt-1 text-[13px] text-foreground">{s.hint}</p>
      <p className="mt-2 text-[12px] text-secondary-foreground">{s.privacy}</p>
      <Button className="mt-4" onClick={handleExport} disabled={isPending} aria-busy={isPending}>
        <Download aria-hidden />
        {isPending ? s.preparing : s.action}
      </Button>
    </section>
  );
}
