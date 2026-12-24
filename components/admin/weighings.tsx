"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet, Scale } from "lucide-react";
import { DeliveryReview } from "@/components/admin/delivery-adjustments";
import { DISTINTA_ACCEPT, readFileAsBase64 } from "@/components/admin/distinta-preview";
import { labelClass } from "@/components/app-ui/label";
import { Sheet, SheetActions } from "@/components/app-ui/sheet";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  applyCycleWeighings,
  getCycleWeighings,
  previewCycleDeliveryUndo,
  previewCycleWeighings,
  readCycleWeightsFile,
  undoCycleDelivery,
  type WeighingProduct,
} from "@/lib/actions/delivery";
import type { DeliveryPreview, WeighingChange } from "@/lib/admin/delivery";
import { readTypedWeights, saveTypedWeights, weighedLine, weighingDraft } from "@/lib/admin/weighing-draft";
import { t } from "@/lib/i18n";
import { deliveryText as d } from "@/lib/i18n/delivery-adjustments";
import { formatDecimalInput, formatMoney, formatNumber } from "@/lib/i18n/format";
import { weighingText as s } from "@/lib/i18n/weighings";
import { shownPricePerKg } from "@/lib/products/weight";

type Loaded = Extract<Awaited<ReturnType<typeof getCycleWeighings>>, { ok: true }>;
type Review =
  | { kind: "weigh"; weights: WeighingChange[]; preview: DeliveryPreview }
  | { kind: "undo"; adjustmentId: string; preview: DeliveryPreview };
type FileResult = Awaited<ReturnType<typeof readCycleWeightsFile>>;
type Failure = "invalid" | "stale" | "unavailable";

/**
 * "Pesate" on a closed cycle: the products paid by weight one at a time, a kg
 * field per member, then one review and one write for everything.
 */
export function Weighings({ cycleId, card }: { cycleId: string; card: boolean }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [reading, setReading] = useState(false);
  const [fileResult, setFileResult] = useState<FileResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);

  function load() {
    setOpen(true);
    setLoaded(null);
    setReview(null);
    setError(null);
    setFileResult(null);
    startTransition(async () => {
      try {
        const result = await getCycleWeighings(cycleId);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        // Weights left by an order that is gone are dropped with it.
        const lines = new Set(result.products.flatMap((p) => p.lines.map((line) => line.orderLineId)));
        const kept = result.editable
          ? Object.fromEntries(Object.entries(readTypedWeights(cycleId)).filter(([id]) => lines.has(id)))
          : {};
        setTyped(kept);
        setIndex((current) => Math.min(current, Math.max(0, result.products.length - 1)));
        setLoaded(result);
      } catch {
        setError("unavailable");
      }
    });
  }

  function type(orderLineId: string, value: string) {
    const next = { ...typed, [orderLineId]: value };
    setTyped(next);
    saveTypedWeights(cycleId, next);
  }

  /** Fills the fields of every product; what is typed for the others stays. */
  function readFile(file: File) {
    setFileResult(null);
    setReading(true);
    startTransition(async () => {
      try {
        const result = await readCycleWeightsFile({ cycleId, fileBase64: await readFileAsBase64(file), fileName: file.name });
        setFileResult(result);
        if (!result.ok) return;
        const next = {
          ...typed,
          ...Object.fromEntries(result.weights.map(({ orderLineId, kg }) => [orderLineId, formatDecimalInput(kg)])),
        };
        setTyped(next);
        saveTypedWeights(cycleId, next);
      } catch {
        setFileResult({ ok: false, error: s.unavailable });
      } finally {
        setReading(false);
      }
    });
  }

  const products = loaded?.products ?? [];
  const product = products[index];
  const { changes, invalidLines, heavy } = weighingDraft(products, typed);
  const showReload = error === "stale" || (!loaded && !isPending);
  const isUndo = review?.kind === "undo";

  function showReview(adjustmentId?: string) {
    if (!loaded || isPending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = adjustmentId
          ? await previewCycleDeliveryUndo(cycleId, adjustmentId)
          : await previewCycleWeighings(cycleId, changes, loaded.loadedSnapshot);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setReview(adjustmentId
          ? { kind: "undo", adjustmentId, preview: result.preview }
          : { kind: "weigh", weights: changes, preview: result.preview });
      } catch {
        setError("unavailable");
      }
    });
  }

  function confirm() {
    if (!review || isPending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = review.kind === "undo"
          ? await undoCycleDelivery(cycleId, review.adjustmentId, review.preview.snapshot)
          : await applyCycleWeighings(cycleId, review.weights, review.preview.snapshot);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (review.kind === "weigh") {
          setTyped({});
          saveTypedWeights(cycleId, {});
        }
        toast.success(review.kind === "undo" ? d.undone : s.done);
        setOpen(false);
      } catch {
        setError("unavailable");
      }
    });
  }

  return (
    <>
      <Button variant="outline" onClick={load}>
        <Scale aria-hidden="true" size={16} />
        {s.title}
      </Button>
      <Sheet
        open={open}
        title={s.title}
        subtitle={review || !loaded ? undefined : loaded.editable ? s.description : s.readOnly}
        onRequestClose={() => !isPending && setOpen(false)}
        footer={(
          <SheetActions>
            <Button
              variant="outline"
              className="flex-1"
              disabled={isPending}
              onClick={() => {
                if (review && !showReload) {
                  setReview(null);
                  setError(null);
                } else {
                  setOpen(false);
                }
              }}
            >
              {review && !showReload ? d.back : t.common.close}
            </Button>
            {showReload ? (
              <Button className="flex-1" onClick={load}>{d.reload}</Button>
            ) : (!loaded || loaded.editable) && (
              <Button
                className="flex-1"
                disabled={isPending || (!review && (changes.length === 0 || invalidLines.size > 0))}
                onClick={review ? confirm : () => showReview()}
              >
                {review ? (isUndo ? d.confirmUndo : s.confirm) : s.review}
              </Button>
            )}
          </SheetActions>
        )}
      >
        {error && <p role="alert" className="mb-3 rounded-lg bg-danger-bg p-3 text-sm text-destructive">{s[error]}</p>}
        {isPending && !loaded && <p role="status" className="py-4 text-sm text-muted-foreground">{s.loading}</p>}
        {review ? (
          <div className="space-y-4">
            <h3 ref={reviewHeading} tabIndex={-1} className="text-sm font-medium">
              {isUndo ? d.undoReview : s.reviewDescription}
            </h3>
            {!isUndo && heavy.length > 0 && (
              <div className="rounded-lg border border-border bg-background p-3 text-sm">
                <p className="font-medium">⚠️ {s.heavyReview}</p>
                <ul className="mt-1 list-disc pl-5">
                  {heavy.map((h) => (
                    <li key={`${h.product}-${h.member}`}>{h.member}, {h.product}: {formatNumber(h.kg)} kg</li>
                  ))}
                </ul>
              </div>
            )}
            <DeliveryReview preview={review.preview} changeLabel={card ? s.cardDifference : undefined} />
          </div>
        ) : loaded && product && (
          <div className="space-y-4">
            {loaded.editable && <WeightsFile result={fileResult} reading={reading} disabled={isPending} onFile={readFile} />}
            <ProductPicker products={products} index={index} typed={typed} onPick={setIndex} />
            <ProductWeights
              key={product.productId}
              product={product}
              typed={typed}
              disabled={isPending || showReload || !loaded.editable}
              onType={type}
            />
            {invalidLines.size > 0 && <p role="alert" className="text-sm text-destructive">{s.invalidInput}</p>}
            {index < products.length - 1 && (
              <Button variant="outline" block onClick={() => setIndex(index + 1)}>
                {s.next}: {products[index + 1].name}
              </Button>
            )}
            {loaded.latestAdjustmentId && (
              <Button
                variant="ghost"
                block
                disabled={isPending || showReload}
                onClick={() => showReview(loaded.latestAdjustmentId ?? undefined)}
              >
                {d.undo}
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

function WeightsFile({
  result,
  reading,
  disabled,
  onFile,
}: {
  result: FileResult | null;
  reading: boolean;
  disabled: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input
        ref={input}
        type="file"
        hidden
        accept={DISTINTA_ACCEPT}
        aria-label={s.upload}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file, corrected, can be picked again.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button variant="outline" block disabled={disabled} onClick={() => input.current?.click()}>
        <FileSpreadsheet aria-hidden="true" size={16} />
        {reading ? s.uploading : s.upload}
      </Button>
      {!result && <p className="mt-1 text-sm text-muted-foreground">{s.uploadHint}</p>}
      {result && !result.ok && (
        <p role="alert" className="mt-2 rounded-lg bg-danger-bg p-3 text-sm text-destructive">{result.error}</p>
      )}
      {result?.ok && (
        <div role="status" className="mt-2 rounded-lg border border-border bg-background p-3 text-sm">
          <p><span className="font-semibold">{s.fileRead(result.weights.length)}</span> {s.fileCheck}</p>
          {result.farFromExpected && <p className="mt-1 font-medium text-destructive">{s.fileEuros}</p>}
          {result.unknown.length > 0 && (
            <>
              <p className="mt-2 font-medium">{s.fileUnknown}</p>
              <ul className="list-disc pl-5">
                {result.unknown.map((name) => <li key={name}>{name}</li>)}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function weighedCount(product: WeighingProduct, typed: Readonly<Record<string, string>>): number {
  return product.lines.filter((line) => {
    const { kg, invalid } = weighedLine(product, line, typed[line.orderLineId]);
    return !invalid && kg !== null;
  }).length;
}

function ProductPicker({
  products,
  index,
  typed,
  onPick,
}: {
  products: readonly WeighingProduct[];
  index: number;
  typed: Readonly<Record<string, string>>;
  onPick: (index: number) => void;
}) {
  const product = products[index];
  return (
    <div className="flex items-center gap-2">
      {products.length > 1 && (
        <Button variant="outline" size="icon" aria-label={s.previous} disabled={index === 0} onClick={() => onPick(index - 1)}>
          <ChevronLeft aria-hidden="true" size={18} />
        </Button>
      )}
      <div className="min-w-0 flex-1 text-center" aria-live="polite">
        <h3 className="text-base font-bold wrap-anywhere">{product.name}</h3>
        <p className="text-sm text-muted-foreground tabular-nums">
          {products.length > 1 && `${index + 1}/${products.length} · `}
          {s.progress(weighedCount(product, typed), product.lines.length)}
        </p>
      </div>
      {products.length > 1 && (
        <Button
          variant="outline"
          size="icon"
          aria-label={s.next}
          disabled={index === products.length - 1}
          onClick={() => onPick(index + 1)}
        >
          <ChevronRight aria-hidden="true" size={18} />
        </Button>
      )}
    </div>
  );
}

function ProductWeights({
  product,
  typed,
  disabled,
  onType,
}: {
  product: WeighingProduct;
  typed: Readonly<Record<string, string>>;
  disabled: boolean;
  onType: (orderLineId: string, value: string) => void;
}) {
  const rate = shownPricePerKg({ ...product, unitPriceCents: product.lines[0].unitPriceCents });
  return (
    <div>
      <p className="text-sm text-secondary-foreground tabular-nums">
        {s.expected(formatMoney(rate), formatNumber(product.expectedKg))}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{s.emptyHint}</p>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {product.lines.map((line) => {
          const value = typed[line.orderLineId];
          const result = weighedLine(product, line, value);
          const id = `kg-${line.orderLineId}`;
          return (
            <li key={line.orderLineId} className="py-2.5">
              <div className="flex items-center gap-3">
                <label htmlFor={id} className="min-w-0 flex-1">
                  <span className={`${labelClass} mb-0 wrap-anywhere`}>{line.memberName}</span>
                  <span className="block text-sm text-muted-foreground tabular-nums">
                    {s.pieces(line.orderedQuantity, formatNumber(product.expectedKg * line.orderedQuantity))}
                  </span>
                </label>
                <div className="flex w-28 shrink-0 items-center gap-1.5">
                  <Input
                    id={id}
                    inputMode="decimal"
                    autoComplete="off"
                    enterKeyHint="next"
                    className="text-right tabular-nums"
                    aria-label={s.kgFor(line.memberName)}
                    aria-invalid={result.invalid}
                    disabled={disabled}
                    value={value ?? (line.weighedKg === null ? "" : formatDecimalInput(line.weighedKg))}
                    onChange={(event) => onType(line.orderLineId, event.target.value)}
                  />
                  <span aria-hidden="true" className="text-sm text-muted-foreground">kg</span>
                </div>
                <span
                  className={`w-18 shrink-0 text-right text-sm tabular-nums ${
                    result.kg === null ? "text-muted-foreground" : "font-semibold text-foreground"
                  }`}
                >
                  {result.invalid ? "" : formatMoney(result.costCents / 100)}
                </span>
              </div>
              {result.kg === 0 && <p className="mt-1 text-sm text-secondary-foreground">{s.notDelivered}</p>}
              {result.heavy && <p className="mt-1 text-sm font-medium text-destructive">{s.heavy}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
