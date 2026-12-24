"use client";

import { useEffect, useRef, useState } from "react";
import { labelClass } from "@/components/app-ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { packWeightKg, parsePriceCell } from "@/lib/csv/pack-weight";
import { t } from "@/lib/i18n";
import { formatDecimalInput } from "@/lib/i18n/format";
import { byWeight, parseExpectedWeight } from "@/lib/products/weight";
import { WeightNote } from "@/components/weight-note";

/**
 * "Si paga a peso" and the expected weight of one piece, inside a product
 * form. Turning it on suggests the weight written in the format or the name;
 * the line below is what the member will read.
 */
export function WeightFields({ defaultValue }: { defaultValue: string | null | undefined }) {
  const w = t.admin.products.weight;
  const [on, setOn] = useState(Boolean(defaultValue));
  const [kg, setKg] = useState(defaultValue ? formatDecimalInput(String(Number(defaultValue))) : "");
  const [prices, setPrices] = useState<{ unitPrice: string; pricePerKg: string | null } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // The other fields of the form are uncontrolled: read them as they change.
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const read = () => {
      const fd = new FormData(form);
      const unitPrice = parsePriceCell(String(fd.get("unitPrice") ?? ""));
      const pricePerKg = parsePriceCell(String(fd.get("pricePerKg") ?? ""));
      setPrices(unitPrice === null ? null : { unitPrice: String(unitPrice), pricePerKg: pricePerKg === null ? null : String(pricePerKg) });
    };
    read();
    form.addEventListener("input", read);
    return () => form.removeEventListener("input", read);
  }, []);

  function toggle(next: boolean) {
    setOn(next);
    const form = root.current?.closest("form");
    if (!next || kg || !form) return;
    const fd = new FormData(form);
    const suggested = packWeightKg(String(fd.get("format") ?? ""), String(fd.get("name") ?? ""));
    if (suggested) setKg(formatDecimalInput(suggested));
  }

  const parsed = parseExpectedWeight(kg);
  const priced =
    prices && typeof parsed === "number" ? byWeight({ ...prices, expectedWeightKg: String(parsed) }) : null;

  return (
    <div ref={root} className="col-span-full rounded-lg border border-border p-3">
      <div className="flex items-center gap-2">
        <label className="flex min-h-(--control-h) flex-1 cursor-pointer items-center gap-2 text-[13px] font-semibold text-foreground">
          <Checkbox checked={on} onCheckedChange={(checked) => toggle(checked === true)} />
          {w.byWeight}
        </label>
        <FieldHelp text={w.help} />
      </div>
      {on && (
        <div className="mt-2">
          <label>
            <span className={labelClass}>{w.expected}</span>
            <Input
              name="expectedWeightKg"
              inputMode="decimal"
              required
              autoComplete="off"
              value={kg}
              aria-invalid={parsed === "invalid"}
              placeholder={w.placeholder}
              onChange={(event) => setKg(event.target.value)}
            />
          </label>
          {parsed === "invalid" ? (
            <p role="alert" className="mt-1 text-[13px] text-destructive">{w.invalid}</p>
          ) : priced ? (
            <p className="mt-1 text-[13px] text-secondary-foreground">
              {w.memberReads} <WeightNote product={priced} />
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
