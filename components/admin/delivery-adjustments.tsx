"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronDown, PackageMinus } from "lucide-react";
import { labelClass } from "@/components/app-ui/label";
import { Sheet, SheetActions } from "@/components/app-ui/sheet";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  applyCycleDelivery,
  getCycleDeliveryLines,
  previewCycleDelivery,
  previewCycleDeliveryUndo,
  undoCycleDelivery,
} from "@/lib/actions/delivery";
import { deliveryDraft, parseSupplierRefund } from "@/lib/admin/delivery-adjustment-draft";
import { t } from "@/lib/i18n";
import { deliveryText as s } from "@/lib/i18n/delivery-adjustments";
import { formatDecimalInput, formatMoney, formatNumber, formatSignedMoney } from "@/lib/i18n/format";

type Loaded = Extract<Awaited<ReturnType<typeof getCycleDeliveryLines>>, { ok: true }>;
type DeliveryLine = Loaded["lines"][number];
type Preview = Extract<Awaited<ReturnType<typeof previewCycleDelivery>>, { ok: true }>["preview"];
type Changes = Parameters<typeof previewCycleDelivery>[1];
type Review =
  | { kind: "adjust"; changes: Changes; preview: Preview }
  | { kind: "undo"; adjustmentId: string; preview: Preview };
type Failure = "invalid" | "stale" | "unavailable";

export function DeliveryAdjustments({ cycleId }: { cycleId: string }) {
  return <DeliveryEditor key={cycleId} cycleId={cycleId} />;
}

function DeliveryEditor({ cycleId }: { cycleId: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [review, setReview] = useState<Review | null>(null);
  const [supplierRefund, setSupplierRefund] = useState("");
  const [error, setError] = useState<Failure | null>(null);
  const [isPending, startTransition] = useTransition();
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);

  function load() {
    setOpen(true);
    setLoaded(null);
    setMissing(new Set());
    setQuantities({});
    setReview(null);
    setSupplierRefund("");
    setError(null);
    startTransition(async () => {
      try {
        const result = await getCycleDeliveryLines(cycleId);
        if (result.ok) setLoaded(result);
        else setError(result.error);
      } catch {
        setError("unavailable");
      }
    });
  }

  function setProductMissing(productId: string, checked: boolean) {
    setMissing((current) => {
      const next = new Set(current);
      if (checked) next.add(productId);
      else next.delete(productId);
      return next;
    });
  }

  const lines = loaded?.lines ?? [];
  const { changes, invalidLines } = deliveryDraft(lines, missing, quantities);
  const refundCents = parseSupplierRefund(supplierRefund);
  const refundInvalid = Number.isNaN(refundCents);

  function showReview(adjustmentId?: string) {
    if (!loaded || isPending || error === "stale") return;
    if (!adjustmentId && (!changes.length || invalidLines.size)) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = adjustmentId
          ? await previewCycleDeliveryUndo(cycleId, adjustmentId)
          : await previewCycleDelivery(cycleId, changes, loaded.loadedSnapshot);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setReview(adjustmentId
          ? { kind: "undo", adjustmentId, preview: result.preview }
          : { kind: "adjust", changes, preview: result.preview });
      } catch {
        setError("unavailable");
      }
    });
  }

  function confirm() {
    if (!review || isPending || error === "stale" || (review.kind === "adjust" && refundInvalid)) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = review.kind === "undo"
          ? await undoCycleDelivery(cycleId, review.adjustmentId, review.preview.snapshot)
          : await applyCycleDelivery(cycleId, review.changes, review.preview.snapshot);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        toast.success(review.kind === "undo" ? s.undone : s.done);
        setOpen(false);
      } catch {
        setError("unavailable");
      }
    });
  }

  const showReload = error === "stale" || (!loaded && !isPending);
  const canReview = loaded && changes.length > 0 && invalidLines.size === 0;
  const isUndo = review?.kind === "undo";

  return (
    <>
      <Button variant="outline" onClick={load}>
        <PackageMinus aria-hidden="true" size={16} />
        {s.title}
      </Button>
      <Sheet
        open={open}
        title={s.title}
        subtitle={review ? undefined : s.description}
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
              {review && !showReload ? s.back : t.admin.common.cancel}
            </Button>
            {showReload ? (
              <Button className="flex-1" onClick={load}>{s.reload}</Button>
            ) : (
              <Button
                className="flex-1"
                disabled={isPending || (review ? !isUndo && refundInvalid : !canReview)}
                onClick={review ? confirm : () => showReview()}
              >
                {review ? (isUndo ? s.confirmUndo : s.confirm) : s.review}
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
              {isUndo ? s.undoReview : s.reviewDescription}
            </h3>
            <DeliveryReview preview={review.preview} />
            {!isUndo && (
              <div>
                <label>
                  <span className={labelClass}>{s.supplierRefund}</span>
                  <Input
                    inputMode="decimal"
                    value={supplierRefund}
                    disabled={isPending}
                    aria-invalid={refundInvalid}
                    onChange={(event) => setSupplierRefund(event.target.value)}
                  />
                </label>
                {refundInvalid ? (
                  <p role="alert" className="mt-1 text-sm text-destructive">{s.invalidRefund}</p>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">{s.supplierHelp}</p>
                )}
                {refundCents !== null && !refundInvalid && (
                  <dl className="mt-3 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
                    <dt>{s.supplierDifference}</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatSignedMoney((refundCents - review.preview.creditCents) / 100)}
                    </dd>
                  </dl>
                )}
              </div>
            )}
          </div>
        ) : loaded && (
          <div className="space-y-4">
            {lines.length === 0 && <p className="text-sm text-muted-foreground">{s.empty}</p>}
            {lines.length > 0 && (
              <DeliveryProducts
                lines={lines}
                missing={missing}
                quantities={quantities}
                invalidLines={invalidLines}
                disabled={isPending || showReload}
                setProductMissing={setProductMissing}
                setQuantity={(id, value) => setQuantities((current) => ({ ...current, [id]: value }))}
              />
            )}
            {invalidLines.size > 0 && <p role="alert" className="text-sm text-destructive">{s.invalidInput}</p>}
            {loaded.latestAdjustmentId && (
              <Button
                variant="outline"
                disabled={isPending || showReload}
                onClick={() => showReview(loaded.latestAdjustmentId ?? undefined)}
              >
                {s.undo}
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

function DeliveryProducts({
  lines,
  missing,
  quantities,
  invalidLines,
  disabled,
  setProductMissing,
  setQuantity,
}: {
  lines: DeliveryLine[];
  missing: ReadonlySet<string>;
  quantities: Readonly<Record<string, string>>;
  invalidLines: ReadonlySet<string>;
  disabled: boolean;
  setProductMissing: (id: string, checked: boolean) => void;
  setQuantity: (id: string, value: string) => void;
}) {
  const byProduct = new Map<string, DeliveryLine[]>();
  for (const line of lines) {
    const productLines = byProduct.get(line.productId) ?? [];
    productLines.push(line);
    byProduct.set(line.productId, productLines);
  }

  return (
    <ul className="space-y-3">
      {[...byProduct].map(([productId, productLines]) => {
        const { productName } = productLines[0];
        const isMissing = missing.has(productId);
        return (
          <li key={productId} className="rounded-lg border border-border p-3">
            <fieldset disabled={disabled}>
              <legend className="max-w-full break-words text-sm font-semibold">{productName}</legend>
              <label className="flex min-h-(--control-h) cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={isMissing}
                  onChange={(event) => setProductMissing(productId, event.target.checked)}
                />
                {s.missing}
              </label>
              {!isMissing && (
                <details>
                  <summary className="flex min-h-(--control-h) cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    <ChevronDown aria-hidden="true" size={16} />
                    {s.partial}
                  </summary>
                  <ul className="divide-y divide-border border-t border-border">
                    {productLines.map((line) => (
                      <li key={line.orderLineId} className="grid items-center gap-2 py-2 sm:grid-cols-2">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{line.memberName}</p>
                          <p className="text-sm text-muted-foreground">
                            {s.ordered} · {formatNumber(line.orderedQuantity)} {line.unit}
                          </p>
                        </div>
                        <label className="min-w-0">
                          <span className={labelClass}>{s.delivered} · {line.unit}</span>
                          <Input
                            inputMode="decimal"
                            aria-label={`${s.delivered} · ${line.memberName} · ${productName} · ${line.unit}`}
                            aria-invalid={invalidLines.has(line.orderLineId)}
                            value={quantities[line.orderLineId] ?? formatDecimalInput(line.actualQuantity)}
                            onChange={(event) => setQuantity(line.orderLineId, event.target.value)}
                          />
                        </label>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </fieldset>
          </li>
        );
      })}
    </ul>
  );
}

/** What changes for each member. `changeLabel` replaces "Variazione saldo" where no balance moves (card cycles). */
export function DeliveryReview({ preview, changeLabel = s.change }: { preview: Preview; changeLabel?: string }) {
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{s.credit}</dt>
          <dd className="font-semibold tabular-nums">{formatMoney(preview.creditCents / 100)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{s.charge}</dt>
          <dd className="font-semibold tabular-nums">{formatMoney(preview.chargeCents / 100)}</dd>
        </div>
      </dl>
      <ul className="divide-y divide-border">
        {preview.members.map((member) => (
          <li key={member.memberId} className="space-y-1 py-2">
            <p className="break-words text-sm font-medium">{member.memberName}</p>
            <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
              <div>
                <dt className="text-muted-foreground">{s.oldTotal}</dt>
                <dd>{formatMoney(member.previousTotalCents / 100)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{s.newTotal}</dt>
                <dd>{formatMoney(member.nextTotalCents / 100)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{changeLabel}</dt>
                <dd className="font-semibold">{formatSignedMoney(member.deltaCents / 100)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
