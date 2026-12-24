"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  adminApplyDistintaImport,
  adminBuildSupplierDistinta,
  adminGetSupplierEmailDefaults,
  adminPreviewDistintaImport,
  adminSendSupplierEmail,
} from "@/lib/actions/admin";
import type { DistintaImportPreview } from "@/lib/csv/distinta-parser";
import { DISTINTA_ACCEPT, DistintaPreviewPanel, readFileAsBase64 } from "@/components/admin/distinta-preview";
import { toast } from "@/components/app-ui/toast";
import { t } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/app-ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OrderSheetChoice } from "@/components/admin/order-sheet-choice";
import { normalizeOrderSheet, type OrderSheet } from "@/lib/suppliers/order-sheet";
import { supplierEmailFormValues } from "@/lib/admin/supplier-email-form";
import { Button } from "@/components/ui/button";

// Admin → Ciclo → Fornitore: every supplier action on a closed cycle (steps 1
// and 2 also on an open cycle past its order deadline), as three
// numbered steps on the page (before, a sheet behind the "🤝 Fornitore" button):
//   1. Scarica la distinta (.xlsx download)
//   2. Inviala per email al fornitore (4-field form)
//   3. Carica la distinta compilata (upload → preview → apply)
//
// The numbers say the usual order; each step works on its own, in any order.
// Only step 3 has multi-step internal state (upload → preview → apply).

function decodeBase64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

type SupplierStepsProps = { cycleId: string; cycleOpen?: boolean; completed?: boolean };

export function SupplierSteps(props: SupplierStepsProps) {
  return <SupplierSession key={props.cycleId} {...props} />;
}

function SupplierSession({ cycleId, completed, cycleOpen = false }: SupplierStepsProps) {
  const router = useRouter();
  // After a mail is sent or a distinta applied, the server data on the page
  // (totals, Conti) is read again.
  const onChanged = () => router.refresh();
  // ── Email defaults / form state ────────────────────────────────────────
  const [defaultsLoading, setDefaultsLoading] = useState(true);
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  // What this send carries: the supplier's usual choice, changed for this time.
  const [orderSheet, setOrderSheet] = useState<OrderSheet>("members");
  const [orderText, setOrderText] = useState<string | null>(null);
  const [numberedNames, setNumberedNames] = useState<{ label: string; fullName: string }[]>([]);

  // ── Action transitions ─────────────────────────────────────────────────
  const [downloading, startDownload] = useTransition();
  const [sending, startSending] = useTransition();

  // ── Upload state ───────────────────────────────────────────────────────
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBase64, setFileBase64] = useState<string | null>(null);
  const [preview, setPreview] = useState<DistintaImportPreview | null>(null);
  const [previewing, startPreview] = useTransition();
  const [applying, startApply] = useTransition();

  useEffect(() => {
    let cancelled = false;
    adminGetSupplierEmailDefaults(cycleId).then((r) => {
      if (cancelled) return;
      setDefaultsLoading(false);
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      const values = supplierEmailFormValues(r);
      setTo(values.to);
      setFrom(values.from);
      setCc(values.cc);
      setSubject(values.subject);
      setOrderSheet(normalizeOrderSheet(r.orderSheet));
      setOrderText(r.orderText);
      setNumberedNames(r.numberedNames);
    });
    return () => {
      cancelled = true;
    };
  }, [cycleId]);

  // ── Handlers ───────────────────────────────────────────────────────────

  function handleDownload() {
    startDownload(async () => {
      const r = await adminBuildSupplierDistinta(cycleId, orderSheet);
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      const blob = decodeBase64ToBlob(
        r.base64,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(t.admin.supplierActions.downloadSuccess);
    });
  }

  // The text is already here: Safari refuses a copy that waits for the server.
  async function handleCopy() {
    if (!orderText) return;
    try {
      await navigator.clipboard.writeText(orderText);
      toast.success(t.admin.orderSheet.copied);
    } catch {
      toast.error(t.admin.orderSheet.copyFailed);
    }
  }

  function handleSendMail() {
    const ccList = cc.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    if (!to.trim()) {
      toast.error(t.admin.supplierActions.recipientRequired);
      return;
    }
    if (!subject.trim()) {
      toast.error(t.admin.supplierActions.subjectRequired);
      return;
    }
    startSending(async () => {
      const r = await adminSendSupplierEmail(cycleId, {
        to: to.trim(),
        from: from.trim() || undefined,
        cc: ccList,
        subject: subject.trim(),
        orderSheet,
      });
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      toast.success(t.admin.supplierActions.mailSent(r.recipient));
      onChanged();
    });
  }

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    readFileAsBase64(file).then(setFileBase64, (err: Error) => toast.error(err.message));
  }, []);

  function handlePreview() {
    if (!fileBase64) return;
    startPreview(async () => {
      const r = await adminPreviewDistintaImport({ cycleId, fileBase64, fileName: fileName ?? undefined });
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      setPreview(r.preview);
      if (r.preview.errors.length > 0) toast.error(r.preview.errors[0]);
    });
  }

  function handleApply() {
    if (!fileBase64 || !preview) return;
    if (preview.errors.length > 0) return;
    if (preview.corrections.length === 0 && preview.shippingChanges.length === 0) {
      toast.error(t.admin.supplierActions.nothingToApply);
      return;
    }
    startApply(async () => {
      const r = await adminApplyDistintaImport({ cycleId, fileBase64, fileName: fileName ?? undefined });
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      toast.success(t.admin.supplierActions.appliedSuccess(r.corrections, r.shippingChanges, r.affectedMembers));
      setPreview(null);
      setFileBase64(null);
      setFileName(null);
      onChanged();
    });
  }

  const sa = t.admin.supplierActions;

  return (
    <ol className="space-y-4">
      <Step n={1} title={sa.downloadSection} description={orderSheet === "totals" ? t.admin.orderSheet.downloadTotals : sa.downloadDescription}>
        <div className="mb-3">
          <OrderSheetChoice name={`sheet-${cycleId}`} value={orderSheet} onChange={setOrderSheet} disabled={defaultsLoading || sending} />
          {orderSheet === "names" && numberedNames.length > 0 && (
            <details className="mt-2 rounded-xl border border-border px-3 text-[13px]">
              <summary className="min-h-11 cursor-pointer content-center font-semibold text-foreground">
                {t.admin.orderSheet.whoIsWho}
              </summary>
              <ul className="space-y-1 pb-3 text-secondary-foreground">
                {numberedNames.map((p) => (
                  <li key={p.label}><span className="font-semibold text-foreground">{p.label}</span>: {p.fullName}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleDownload}
            disabled={downloading || defaultsLoading}
            className="min-h-11 w-full rounded-xl px-5 sm:w-auto border border-accent/30 bg-accent-bg py-2.5 text-[13px] font-bold text-accent-text active:scale-95 disabled:opacity-50"
          >
            {downloading ? t.admin.supplierActions.downloading : t.admin.supplierActions.downloadButton}
          </button>
          {orderText && (
            <Button variant="outline" className="w-full sm:w-auto" onClick={handleCopy}>
              {t.admin.orderSheet.copy}
            </Button>
          )}
        </div>
      </Step>

      <Step n={2} title={sa.emailSection} description={sa.emailDescription}>
        {defaultsLoading ? (
          <div className="py-4 text-center text-[12px] text-secondary-foreground">{t.admin.supplierActions.loadingDefaults}</div>
        ) : (
          <div className="space-y-2.5">
            <div>
              <Label htmlFor="sup-mail-to">{t.admin.supplierActions.recipientLabel}</Label>
              <Input
                id="sup-mail-to"
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                disabled={sending}
                className="min-h-11"
              />
            </div>
            <div>
              <Label htmlFor="sup-mail-from">{t.admin.supplierActions.senderLabel}</Label>
              <Input
                id="sup-mail-from"
                type="email"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                disabled={sending}
                placeholder={t.admin.supplierActions.senderPlaceholder}
                className="min-h-11"
              />
              <p className="mt-0.5 text-label text-muted-foreground">
                {t.admin.supplierActions.senderHint}
              </p>
            </div>
            <div>
              <Label htmlFor="sup-mail-cc">{t.admin.supplierActions.ccLabel}</Label>
              <Textarea
                id="sup-mail-cc"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                disabled={sending}
                rows={2}
                className="resize-none"
              />
            </div>
            <div>
              <Label htmlFor="sup-mail-subject">{t.admin.supplierActions.subjectLabel}</Label>
              <Input
                id="sup-mail-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={sending}
                className="min-h-11"
              />
            </div>
            <Button
              onClick={handleSendMail}
              disabled={defaultsLoading || sending}
              className="w-full sm:w-auto"
            >
              {sending ? t.admin.common.sending : t.admin.supplierActions.sendButton}
            </Button>
          </div>
        )}
      </Step>

      {completed ? null : cycleOpen ? (
        // Open past the deadline: the completed sheet is applied by the close itself.
        <Step n={3} title={sa.uploadSection} description={orderSheet === "totals" ? t.admin.orderSheet.uploadTotals : sa.uploadAtClose} />
      ) : (
      <Step n={3} title={sa.uploadSection} description={orderSheet === "totals" ? t.admin.orderSheet.uploadTotals : sa.uploadDescription}>
        <input
          type="file"
          aria-label={t.admin.supplierActions.uploadSection}
          accept={DISTINTA_ACCEPT}
          onChange={onFileChange}
          className="block w-full cursor-pointer rounded-xl border border-dashed border-primary/40 bg-card px-3 py-2 text-[12px] file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-label file:font-bold file:text-primary-foreground"
        />
        {fileName && (
          <p className="mt-1 text-label text-secondary-foreground">
            {t.admin.importWizard.fileInfo(fileName)}
          </p>
        )}
        <Button
          onClick={handlePreview}
          disabled={!fileBase64 || previewing}
          className="mt-2 w-full sm:w-auto"
        >
          {previewing ? t.admin.supplierActions.previewing : t.admin.supplierActions.previewButton}
        </Button>

        {preview && (
          <div className="mt-3 space-y-3">
            <DistintaPreviewPanel preview={preview} />

            <Button
              onClick={handleApply}
              disabled={
                preview.errors.length > 0 ||
                (preview.corrections.length === 0 && preview.shippingChanges.length === 0) ||
                applying
              }
              className="w-full sm:w-auto"
            >
              {applying ? t.admin.supplierActions.applying : t.admin.supplierActions.applyButton}
            </Button>
          </div>
        )}
      </Step>
      )}
    </ol>
  );
}

function Step({ n, title, description, children }: { n: number; title: string; description: string; children?: ReactNode }) {
  return (
    <li className="rounded-2xl border border-border bg-card p-4">
      <h3 className="flex items-center gap-2 text-[14px] font-bold text-foreground">
        <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-label font-bold text-primary-foreground">
          {n}
        </span>
        <span>
          <span className="sr-only">{t.admin.supplierActions.stepLabel(n)}: </span>
          {title}
        </span>
      </h3>
      <p className={`mt-1 max-w-prose text-[13px] text-secondary-foreground ${children ? "mb-3" : ""}`}>{description}</p>
      {children}
    </li>
  );
}
