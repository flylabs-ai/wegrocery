"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/app-ui/sheet";
import { confirmDiscard } from "@/components/app-ui/confirm";
import { EmojiPicker } from "@/components/ui/emoji-picker";
import {
  adminInspectSupplierListing,
  adminApplySupplierListingImport,
  adminSavedProductEmojis,
  type WizardInspectionResult,
  type WizardApplyInput,
} from "@/lib/actions/admin-products";
import {
  REQUIRED_FIELDS,
  STOCK_FIELDS,
  TARGET_FIELDS,
  TARGET_LABEL,
  assignColumn,
  fieldUsingColumn,
  type TargetField,
} from "@/lib/csv/header-heuristics";
import { parsePriceCell, resolvePricePerKg } from "@/lib/csv/pack-weight";
import { formatEur, guessProductCategory, isGenericCategoryLabel } from "@/lib/utils";
import { productEmojiKey, resolveProductEmoji, rowsWithSameName } from "@/lib/products/emoji";
import { t } from "@/lib/i18n";
import {
  createListingWizardState,
  getListingSheetDefaults,
  getSuggestedSupplierSelection,
  uniqueProductNames,
} from "@/lib/csv/listing-wizard-state";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Checkbox } from "@/components/ui/checkbox";

type Props = {
  open: boolean;
  onClose: () => void;
  // When provided, the wizard offers an "add to this cycle" toggle defaulted
  // to ON. When null/undefined, the toggle is hidden (catalogue-only import).
  cycleId?: string | null;
  cycleTitle?: string | null;
};

type Step = 1 | 2 | 3;

export function ImportListingWizard(props: Props) {
  if (!props.open) return null;
  return <ImportListingWizardSession onClose={props.onClose} cycleId={props.cycleId} cycleTitle={props.cycleTitle} />;
}

function ImportListingWizardSession({ onClose, cycleId, cycleTitle }: Omit<Props, "open">) {
  const initialState = createListingWizardState(cycleId);
  const [step, setStep] = useState<Step>(initialState.step);
  const [pending, startTransition] = useTransition();
  const [filename, setFilename] = useState(initialState.filename);
  const [inspection, setInspection] = useState<WizardInspectionResult | null>(initialState.inspection);
  const [sheetIdx, setSheetIdx] = useState(initialState.sheetIdx);
  const [supplierMode, setSupplierMode] = useState(initialState.supplierMode);
  const [existingSupplierId, setExistingSupplierId] = useState(initialState.existingSupplierId);
  const [newSupplierName, setNewSupplierName] = useState(initialState.newSupplierName);
  const [mapping, setMapping] = useState(initialState.mapping);
  const [selectedIndexes, setSelectedIndexes] = useState(initialState.selectedIndexes);
  const [emojiOverrides, setEmojiOverrides] = useState(initialState.emojiOverrides);
  const [addToCycle, setAddToCycle] = useState<boolean>(initialState.addToCycle);
  const [updatePriceOnDup, setUpdatePriceOnDup] = useState<boolean>(initialState.updatePriceOnDup);
  const [computePpk, setComputePpk] = useState<boolean>(initialState.computePpk);
  const [replaceSuspectPpk, setReplaceSuspectPpk] = useState<boolean>(initialState.replaceSuspectPpk);

  const sheet = inspection?.inspection.sheets[sheetIdx] ?? null;
  const [previousInspection, setPreviousInspection] = useState<WizardInspectionResult | null>(null);
  if (inspection && inspection !== previousInspection) {
    setPreviousInspection(inspection);
    const suggestedSupplier = getSuggestedSupplierSelection(inspection);
    if (suggestedSupplier?.mode === "existing") {
      setSupplierMode("existing");
      setExistingSupplierId(suggestedSupplier.supplierId);
    } else if (suggestedSupplier?.mode === "new") {
      setSupplierMode("new");
    }
  }

  const [previousSheet, setPreviousSheet] = useState<{
    inspection: WizardInspectionResult;
    sheetIdx: number;
    cycleId?: string | null;
  } | null>(null);
  if (
    inspection &&
    sheet &&
    (previousSheet?.inspection !== inspection || previousSheet.sheetIdx !== sheetIdx || previousSheet.cycleId !== cycleId)
  ) {
    setPreviousSheet({ inspection, sheetIdx, cycleId });
    const defaults = getListingSheetDefaults(inspection, sheetIdx, cycleId);
    setMapping(defaults.mapping);
    setSelectedIndexes(defaults.selectedIndexes);
    setEmojiOverrides(defaults.emojiOverrides);
    setReplaceSuspectPpk(defaults.replaceSuspectPpk);
  }

  function handleFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        toast.error(t.admin.importWizard.cannotReadFile);
        return;
      }
      const base64 = result.split(",")[1] ?? "";
      startTransition(async () => {
        const res = await adminInspectSupplierListing(file.name, base64);
        if ("error" in res && res.error) {
          toast.error(res.error);
          return;
        }
        if (!res.data) {
          toast.error(t.admin.importWizard.emptyResponse);
          return;
        }
        setFilename(file.name);
        setInspection(res.data);
        setSheetIdx(0);
      });
    };
    reader.readAsDataURL(file);
  }

  const supplierResolved =
    supplierMode === "existing"
      ? !!existingSupplierId
      : newSupplierName.trim().length > 0;

  const requiredMapped = REQUIRED_FIELDS.every((f) => mapping[f] !== undefined);

  function buildApplyInput(): WizardApplyInput | null {
    if (!sheet) return null;
    return {
      supplier:
        supplierMode === "existing"
          ? { existingId: existingSupplierId }
          : { newName: newSupplierName.trim() },
      columns: sheet.columns,
      rows: sheet.rows,
      mapping,
      emojiOverrides,
      selectedIndexes: [...selectedIndexes].sort((a, b) => a - b),
      updatePriceOnDuplicate: updatePriceOnDup,
      cycleId: addToCycle && cycleId ? cycleId : null,
      computePricePerKg: computePpk,
      replaceSuspectPricePerKg: replaceSuspectPpk,
    };
  }

  function handleApply() {
    const input = buildApplyInput();
    if (!input) return;
    startTransition(async () => {
      const res = await adminApplySupplierListingImport(input);
      if ("error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      const d = res.data!;
      const bits = [
        d.added ? t.admin.importWizard.importAdded(d.added) : null,
        d.updated ? t.admin.importWizard.importUpdated(d.updated) : null,
        d.skipped ? t.admin.importWizard.importSkipped(d.skipped) : null,
        d.invalid ? t.admin.importWizard.importInvalid(d.invalid) : null,
        d.addedToCycle ? t.admin.importWizard.importAddedToCycle(d.addedToCycle) : null,
        d.limitsSet ? t.admin.importWizard.importLimitsSet(d.limitsSet) : null,
        d.limitsBelowSold ? t.admin.importWizard.importLimitsBelowSold(d.limitsBelowSold) : null,
      ].filter(Boolean);
      toast.success(t.admin.importWizard.importSuccess(bits.join(", ")));
      onClose();
    });
  }

  // A file already read is work in progress: closing asks first.
  async function requestClose() {
    if (pending) return;
    if (filename && !(await confirmDiscard())) return;
    onClose();
  }

  return (
    <Sheet
      open={true}
      onRequestClose={() => void requestClose()}
      size="lg"
      title={
        step === 1
          ? t.admin.importWizard.step1Title
          : step === 2
            ? t.admin.importWizard.step2Title
            : t.admin.importWizard.step3Title
      }
      subtitle={`${cycleTitle ? `${cycleTitle} · ` : ""}${t.admin.cycle.importListing} · ${t.admin.importWizard.stepIndicator(step, 3)}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-label text-secondary-foreground">
            {step === 1 && filename && t.admin.importWizard.fileInfo(filename)}
            {step === 2 && !requiredMapped && (
              <span className="text-destructive">{t.admin.importWizard.requiredMissingWarning}</span>
            )}
            {step === 3 && (
              <>{t.admin.importWizard.selectedCount(selectedIndexes.size, sheet?.rows.length ?? 0)}</>
            )}
          </div>
          <div className="flex gap-2">
            {step > 1 && (
              <Button variant="outline" onClick={() => setStep((s) => (s - 1) as Step)}>
                {t.admin.importWizard.back}
              </Button>
            )}
            {step < 3 && (
              <Button
                disabled={
                  pending ||
                  (step === 1 && (!inspection || !supplierResolved)) ||
                  (step === 2 && !requiredMapped)
                }
                onClick={() => setStep((s) => (s + 1) as Step)}
              >
                {t.admin.importWizard.next}
              </Button>
            )}
            {step === 3 && (
              <Button
                disabled={pending || selectedIndexes.size === 0 || !supplierResolved}
                onClick={handleApply}
              >
                {pending ? t.admin.importWizard.importing : t.admin.importWizard.import}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <p className="mb-4 text-[13px] leading-snug text-secondary-foreground">
        {step === 1 && t.admin.importWizard.step1Description}
        {step === 2 && t.admin.importWizard.step2Description}
        {step === 3 && t.admin.importWizard.step3Description}
      </p>
      {step === 1 && (
        <Step1Upload
          filename={filename}
          pending={pending}
          onFile={handleFile}
          inspection={inspection}
          sheetIdx={sheetIdx}
          setSheetIdx={setSheetIdx}
          supplierMode={supplierMode}
          setSupplierMode={setSupplierMode}
          existingSupplierId={existingSupplierId}
          setExistingSupplierId={setExistingSupplierId}
          newSupplierName={newSupplierName}
          setNewSupplierName={setNewSupplierName}
        />
      )}
      {step === 2 && sheet && (
        <Step2Mapping sheet={sheet} mapping={mapping} setMapping={setMapping} stockFields={!!cycleId} />
      )}
      {step === 3 && sheet && (
        <Step3Review
          sheet={sheet}
          mapping={mapping}
          selectedIndexes={selectedIndexes}
          setSelectedIndexes={setSelectedIndexes}
          emojiOverrides={emojiOverrides}
          setEmojiOverrides={setEmojiOverrides}
          addToCycle={addToCycle}
          setAddToCycle={setAddToCycle}
          updatePriceOnDup={updatePriceOnDup}
          setUpdatePriceOnDup={setUpdatePriceOnDup}
          hasCycle={!!cycleId}
          computePpk={computePpk}
          setComputePpk={setComputePpk}
          replaceSuspectPpk={replaceSuspectPpk}
          setReplaceSuspectPpk={setReplaceSuspectPpk}
        />
      )}
    </Sheet>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Step 1
// ────────────────────────────────────────────────────────────────────────────

function Step1Upload({
  filename,
  pending,
  onFile,
  inspection,
  sheetIdx,
  setSheetIdx,
  supplierMode,
  setSupplierMode,
  existingSupplierId,
  setExistingSupplierId,
  newSupplierName,
  setNewSupplierName,
}: {
  filename: string;
  pending: boolean;
  onFile: (f: File) => void;
  inspection: WizardInspectionResult | null;
  sheetIdx: number;
  setSheetIdx: (i: number) => void;
  supplierMode: "existing" | "new";
  setSupplierMode: (m: "existing" | "new") => void;
  existingSupplierId: string;
  setExistingSupplierId: (s: string) => void;
  newSupplierName: string;
  setNewSupplierName: (s: string) => void;
}) {
  return (
    <div className="space-y-5">
      <label className="block rounded-xl border-2 border-dashed border-border bg-card p-6 text-center">
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
          }}
        />
        <div className="text-[13px] font-semibold text-foreground">
          {pending ? t.admin.importWizard.readingFile : filename ? t.admin.importWizard.fileSelected(filename) : t.admin.importWizard.fileDropLabel}
        </div>
        <div className="mt-1 text-label text-secondary-foreground">
          {t.admin.importWizard.fileDropHint}
        </div>
      </label>

      {inspection && inspection.inspection.sheets.length > 1 && (
        <div>
          <div className="mb-1 text-label font-semibold uppercase tracking-wider text-secondary-foreground">
            {t.admin.importWizard.sheetLabel}
          </div>
          <div className="flex flex-wrap gap-2">
            {inspection.inspection.sheets.map((s, i) => (
              <button
                key={s.sheetName}
                onClick={() => setSheetIdx(i)}
                className={`rounded-full border px-3 py-1 text-[12px] ${
                  i === sheetIdx
                    ? "border-primary bg-primary-bg text-foreground"
                    : "border-border bg-card text-secondary-foreground"
                }`}
              >
                {s.sheetName} ({s.rows.length})
              </button>
            ))}
          </div>
        </div>
      )}

      {inspection && (
        <div>
          <div className="mb-1 text-label font-semibold uppercase tracking-wider text-secondary-foreground">
            {t.admin.importWizard.supplierLabel}
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setSupplierMode("existing")}
              className={`flex-1 rounded-lg border px-3 py-2 text-[12px] ${
                supplierMode === "existing"
                  ? "border-primary bg-primary-bg"
                  : "border-border bg-card"
              }`}
            >
              {t.admin.importWizard.supplierExisting}
            </button>
            <button
              onClick={() => setSupplierMode("new")}
              className={`flex-1 rounded-lg border px-3 py-2 text-[12px] ${
                supplierMode === "new"
                  ? "border-primary bg-primary-bg"
                  : "border-border bg-card"
              }`}
            >
              {t.admin.importWizard.supplierNew}
            </button>
          </div>
          {supplierMode === "existing" ? (
            <NativeSelect
              value={existingSupplierId}
              onChange={(e) => setExistingSupplierId(e.target.value)}
              wrapperClassName="mt-2"
            >
              <option value="">{t.admin.importWizard.supplierSelectPlaceholder}</option>
              {inspection.suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <Input
              type="text"
              value={newSupplierName}
              onChange={(e) => setNewSupplierName(e.target.value)}
              placeholder={t.admin.importWizard.supplierNewPlaceholder}
              className="mt-2"
            />
          )}
          {inspection.inspection.supplierHints.length > 0 && supplierMode === "existing" && (
            <div className="mt-2 text-label text-secondary-foreground">
              {t.admin.importWizard.supplierSuggestedHint(inspection.inspection.supplierHints[0].text)}
              {inspection.suggestedSupplierId === "" || !inspection.suggestedSupplierId
                ? t.admin.importWizard.supplierNoMatch
                : ""}
            </div>
          )}
        </div>
      )}

      {inspection && (
        <div>
          <div className="mb-1 text-label font-semibold uppercase tracking-wider text-secondary-foreground">
            {t.admin.importWizard.previewLabel(inspection.inspection.sheets[sheetIdx]?.rows.length ?? 0)}
          </div>
          <PreviewTable
            columns={inspection.inspection.sheets[sheetIdx]?.columns ?? []}
            rows={(inspection.inspection.sheets[sheetIdx]?.rows ?? []).slice(0, 5)}
          />
        </div>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Step 2
// ────────────────────────────────────────────────────────────────────────────

function Step2Mapping({
  sheet,
  mapping,
  setMapping,
  stockFields,
}: {
  sheet: { columns: string[]; rows: string[][] };
  mapping: Partial<Record<TargetField, number>>;
  setMapping: (m: Partial<Record<TargetField, number>>) => void;
  // Disponibili and Massimo per socio: only an import into a cycle sets them.
  stockFields: boolean;
}) {
  // Picking a column another field holds moves it: say which field let go.
  const [freedNotice, setFreedNotice] = useState<string | null>(null);
  const columnName = (i: number) => sheet.columns[i] || t.admin.importWizard.columnPlaceholder(i + 1);
  return (
    <div className="space-y-4">
      {freedNotice && (
        <p role="status" className="rounded-lg bg-primary-bg px-3 py-2 text-[12px] text-foreground">
          {freedNotice}
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {TARGET_FIELDS.filter((field) => stockFields || !STOCK_FIELDS.includes(field)).map((field) => {
          const required = REQUIRED_FIELDS.includes(field);
          const value = mapping[field];
          return (
            <label key={field} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[12px]">
              <span className="w-24 shrink-0 font-semibold text-foreground">
                {TARGET_LABEL[field]}
                {required && <span className="text-destructive"> *</span>}
              </span>
              <NativeSelect
                value={value === undefined ? "" : String(value)}
                onChange={(e) => {
                  const v = e.target.value;
                  const col = v === "" ? undefined : Number(v);
                  const { mapping: next, freed } = assignColumn(mapping, field, col);
                  setMapping(next);
                  setFreedNotice(
                    freed && col !== undefined
                      ? t.admin.importWizard.columnFreed(columnName(col), TARGET_LABEL[field], TARGET_LABEL[freed])
                      : null,
                  );
                }}
                wrapperClassName="flex-1"
                className="rounded py-1 pl-2 text-[12px]"
              >
                <option value="">(ignora)</option>
                {sheet.columns.map((_, i) => {
                  const usedBy = fieldUsingColumn(mapping, i, field);
                  return (
                    <option key={i} value={i}>
                      {columnName(i)}
                      {usedBy ? ` ${t.admin.importWizard.columnUsedBy(TARGET_LABEL[usedBy])}` : ""}
                    </option>
                  );
                })}
              </NativeSelect>
            </label>
          );
        })}
      </div>
      <div>
        <div className="mb-1 text-label font-semibold uppercase tracking-wider text-secondary-foreground">
          {t.admin.importWizard.step2PreviewLabel}
        </div>
        <PreviewTable columns={sheet.columns} rows={sheet.rows.slice(0, 5)} highlightMap={mapping} />
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Step 3
// ────────────────────────────────────────────────────────────────────────────

function Step3Review({
  sheet,
  mapping,
  selectedIndexes,
  setSelectedIndexes,
  emojiOverrides,
  setEmojiOverrides,
  addToCycle,
  setAddToCycle,
  updatePriceOnDup,
  setUpdatePriceOnDup,
  hasCycle,
  computePpk,
  setComputePpk,
  replaceSuspectPpk,
  setReplaceSuspectPpk,
}: {
  sheet: { columns: string[]; rows: string[][] };
  mapping: Partial<Record<TargetField, number>>;
  selectedIndexes: Set<number>;
  setSelectedIndexes: (s: Set<number>) => void;
  emojiOverrides: Record<number, string>;
  setEmojiOverrides: (m: Record<number, string>) => void;
  addToCycle: boolean;
  setAddToCycle: (b: boolean) => void;
  updatePriceOnDup: boolean;
  setUpdatePriceOnDup: (b: boolean) => void;
  hasCycle: boolean;
  computePpk: boolean;
  setComputePpk: (b: boolean) => void;
  replaceSuspectPpk: boolean;
  setReplaceSuspectPpk: (b: boolean) => void;
}) {
  function cell(rowIdx: number, field: TargetField): string {
    const col = mapping[field];
    if (col === undefined) return "";
    return sheet.rows[rowIdx]?.[col] ?? "";
  }

  const names = useMemo(
    () => sheet.rows.map((r) => (mapping.name === undefined ? "" : (r[mapping.name] ?? "").trim())),
    [sheet.rows, mapping.name],
  );
  const wanted = useMemo(() => uniqueProductNames(names), [names]);
  // The icons the group already uses for these names: the import keeps them,
  // so the preview shows them instead of the guess from the name.
  const [savedEmojis, setSavedEmojis] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    if (wanted.length === 0) return;
    adminSavedProductEmojis(wanted)
      .then((res) => {
        if (!cancelled && res.data) setSavedEmojis(res.data);
      })
      .catch(() => {
        // The preview falls back to the name match; the import still keeps
        // the saved icons on the server.
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  const visibleSavedEmojis = wanted.length === 0 ? {} : savedEmojis;

  function rowEmoji(i: number) {
    const name = names[i] ?? "";
    return resolveProductEmoji(name, emojiOverrides[i], visibleSavedEmojis[productEmojiKey(name)]);
  }

  // Picking an icon on one row picks it for every row with the same name.
  function pickEmoji(i: number, emoji: string) {
    const next = { ...emojiOverrides };
    for (const j of rowsWithSameName(names, i)) next[j] = emoji;
    setEmojiOverrides(next);
  }

  function toggle(idx: number) {
    const next = new Set(selectedIndexes);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setSelectedIndexes(next);
  }
  function toggleAll() {
    if (selectedIndexes.size === sheet.rows.length) setSelectedIndexes(new Set());
    else setSelectedIndexes(new Set(sheet.rows.map((_, i) => i)));
  }

  const unmatchedEmojiCount = useMemo(
    () =>
      sheet.rows.filter((_, i) => selectedIndexes.has(i) && Boolean(names[i]) && rowEmoji(i).source === "fallback")
        .length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet.rows, selectedIndexes, emojiOverrides, names, savedEmojis],
  );

  // Same rule as the server (resolveRow), so the preview shows what is saved.
  const pricePerKg = useMemo(
    () =>
      sheet.rows.map((_, i) => {
        const unitPrice = parsePriceCell(cell(i, "unitPrice"));
        if (unitPrice == null) return null;
        return resolvePricePerKg({
          unitPrice,
          filePricePerKg: parsePriceCell(cell(i, "pricePerKg")),
          format: cell(i, "format") || null,
          name: cell(i, "name"),
          computeWhenMissing: computePpk,
          replaceSuspect: replaceSuspectPpk,
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet.rows, mapping, computePpk, replaceSuspectPpk],
  );
  const suspectCount = pricePerKg.filter((r, i) => r?.suspect && selectedIndexes.has(i)).length;

  return (
    <div className="space-y-3">
      {suspectCount > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-[12px] text-foreground"
        >
          <span className="flex-1">
            {replaceSuspectPpk
              ? t.admin.importWizard.replacedPricePerKg(suspectCount)
              : t.admin.importWizard.suspectPricePerKg(suspectCount)}
          </span>
          <Button size="sm" variant="outline" onClick={() => setReplaceSuspectPpk(!replaceSuspectPpk)}>
            {replaceSuspectPpk
              ? t.admin.importWizard.keepFilePricePerKg
              : t.admin.importWizard.useComputedPricePerKg}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-primary-bg px-3 py-2 text-[12px]">
        <label className="flex items-center gap-2 pointer-coarse:min-h-11">
          <Checkbox checked={updatePriceOnDup} onCheckedChange={(checked) => setUpdatePriceOnDup(checked)} />
          {t.admin.importWizard.updatePriceOnDup}
        </label>
        {hasCycle && (
          <label className="flex items-center gap-2 pointer-coarse:min-h-11">
            <Checkbox checked={addToCycle} onCheckedChange={(checked) => setAddToCycle(checked)} />
            {t.admin.importWizard.addToCycle}
          </label>
        )}
        <label className="flex items-center gap-2 pointer-coarse:min-h-11">
          <Checkbox checked={computePpk} onCheckedChange={(checked) => setComputePpk(checked)} />
          {t.admin.importWizard.computePricePerKg}
        </label>
        {unmatchedEmojiCount > 0 && (
          <span className="ml-auto text-destructive">
            {t.admin.importWizard.unmatchedEmojis(unmatchedEmojiCount)}
          </span>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-[12px]">
          <thead className="border-b border-border bg-background">
            <tr>
              <th className="p-2 text-left">
                <Checkbox
                  checked={selectedIndexes.size === sheet.rows.length && sheet.rows.length > 0}
                  onCheckedChange={toggleAll}
                />
              </th>
              <th className="p-2 text-left">{t.admin.importWizard.colIconHeader}</th>
              <th className="p-2 text-left">{t.admin.importWizard.colNameHeader}</th>
              <th className="p-2 text-left">{t.admin.importWizard.colVariantHeader}</th>
              <th className="p-2 text-left">{t.admin.importWizard.colCategoryHeader}</th>
              <th className="p-2 text-left">{t.admin.importWizard.colFormatHeader}</th>
              <th className="p-2 text-right">{t.admin.importWizard.colPriceHeader}</th>
              <th className="p-2 text-right">{t.admin.importWizard.colPriceKgHeader}</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((_, i) => {
              const name = cell(i, "name");
              const { emoji: currentEmoji, source: emojiSource } = rowEmoji(i);
              const selected = selectedIndexes.has(i);
              const fileCategoryRaw = cell(i, "category");
              // A generic catch-all ("Altro", "Varie"...) or a code ("1503")
              // doesn't count as a real file category — mirrors resolveRow.
              const fileCategory =
                fileCategoryRaw && !isGenericCategoryLabel(fileCategoryRaw) ? fileCategoryRaw : "";
              // The name-based guess wins whenever it recognizes the product —
              // mirrors resolveRow (see comment there for why).
              const nameGuess = name ? guessProductCategory(name) : null;
              const guessedCategory = nameGuess || fileCategory;
              const ignoredCategory = !guessedCategory && fileCategoryRaw ? fileCategoryRaw : "";
              return (
                <tr key={i} className={`border-b border-border ${selected ? "" : "opacity-40"}`}>
                  <td className="p-2 align-middle">
                    <Checkbox checked={selected} onCheckedChange={() => toggle(i)} />
                  </td>
                  <td className="p-2 align-middle">
                    <EmojiPicker
                      name={`emoji_${i}`}
                      value={currentEmoji}
                      onChange={(v) => pickEmoji(i, v)}
                    />
                    {emojiSource === "fallback" && (
                      <div className="text-label text-destructive">{t.admin.importWizard.emojiNotAuto}</div>
                    )}
                  </td>
                  <td className="p-2 align-middle font-semibold">{name || <em className="text-destructive">{t.admin.importWizard.emptyName}</em>}</td>
                  <td className="p-2 align-middle text-secondary-foreground">{cell(i, "variant")}</td>
                  <td className="p-2 align-middle text-secondary-foreground">
                    {guessedCategory ? (
                      <span>
                        {guessedCategory}
                        {nameGuess && <span className="ml-1 text-label text-primary-text">{t.admin.importWizard.autoCategory}</span>}
                      </span>
                    ) : ignoredCategory ? (
                      <span className="text-muted-foreground">
                        -
                        <span className="ml-1 text-label">
                          {t.admin.importWizard.ignoredCategory(ignoredCategory)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="p-2 align-middle text-secondary-foreground">{cell(i, "format")}</td>
                  <td className="p-2 text-right align-middle tabular-nums">{cell(i, "unitPrice")}</td>
                  <td className="p-2 text-right align-middle tabular-nums text-secondary-foreground">
                    <PricePerKgCell resolution={pricePerKg[i]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PricePerKgCell({ resolution }: { resolution: ReturnType<typeof resolvePricePerKg> | null }) {
  if (!resolution || resolution.value == null) return <span className="text-muted-foreground">-</span>;
  return (
    <span className={resolution.suspect && resolution.source === "file" ? "font-semibold text-destructive" : undefined}>
      {formatEur(resolution.value)}
      {resolution.source === "computed" && (
        <span className="ml-1 text-label text-primary-text">{t.admin.importWizard.pricePerKgComputed}</span>
      )}
    </span>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Shared preview table
// ────────────────────────────────────────────────────────────────────────────

function PreviewTable({
  columns,
  rows,
  highlightMap,
}: {
  columns: string[];
  rows: string[][];
  highlightMap?: Partial<Record<TargetField, number>>;
}) {
  const highlights = useMemo(() => {
    const m = new Map<number, string>();
    if (!highlightMap) return m;
    for (const [k, v] of Object.entries(highlightMap)) {
      if (v !== undefined) m.set(v as number, k);
    }
    return m;
  }, [highlightMap]);

  if (!columns.length) return <div className="text-label text-secondary-foreground">{t.admin.importWizard.noColumnsDetected}</div>;

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-label">
        <thead className="border-b border-border bg-background">
          <tr>
            {columns.map((c, i) => {
              const hi = highlights.get(i);
              return (
                <th key={i} className="p-2 text-left">
                  <div className="font-semibold text-foreground">{c || t.admin.importWizard.columnPlaceholder(i + 1)}</div>
                  {hi && (
                    <div className="font-mono text-label uppercase text-primary-text">
                      → {TARGET_LABEL[hi as TargetField]}
                    </div>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border">
              {columns.map((_, ci) => (
                <td key={ci} className="p-2 text-secondary-foreground">
                  {r[ci] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
