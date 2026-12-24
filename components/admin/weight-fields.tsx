"use client";

import { useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldHelp } from "@/components/ui/field-help";
import { Input } from "@/components/ui/input";
import { packWeightKg } from "@/lib/csv/pack-weight";
import { t } from "@/lib/i18n";
import { formatDecimalInput } from "@/lib/i18n/format";
import { parseExpectedWeight } from "@/lib/products/weight";

/**
 * "Il prezzo dipende dal peso effettivo" and, once on, about how much one piece
 * weighs, inside a product form. Turning it on suggests the weight written in the
 * format or the name. No price here: the only one to set is the piece's.
 */
export function WeightFields({ defaultValue }: { defaultValue: string | null | undefined }) {
  const w = t.admin.products.weight;
  const [on, setOn] = useState(Boolean(defaultValue));
  const [kg, setKg] = useState(defaultValue ? formatDecimalInput(String(Number(defaultValue))) : "");
  const root = useRef<HTMLDivElement>(null);

  function toggle(next: boolean) {
    setOn(next);
    const form = root.current?.closest("form");
    if (!next || kg || !form) return;
    const fd = new FormData(form);
    const suggested = packWeightKg(String(fd.get("format") ?? ""), String(fd.get("name") ?? ""));
    if (suggested) setKg(formatDecimalInput(suggested));
  }

  const parsed = parseExpectedWeight(kg);

  return (
    <div ref={root} className="col-span-full flex flex-wrap items-center gap-x-5">
      <div className="flex items-center gap-1">
        <label className="flex min-h-(--control-h) cursor-pointer items-center gap-2 text-[13px] font-semibold text-foreground pointer-coarse:min-h-11">
          {/* A square tick: as tall as a field it reads as an empty round button. */}
          <Checkbox
            className="hit-44 size-6 min-h-0 min-w-0 rounded-md pointer-coarse:min-h-0 pointer-coarse:min-w-0"
            checked={on}
            onCheckedChange={(checked) => toggle(checked === true)}
          />
          {w.byWeight}
        </label>
        <FieldHelp text={w.help} />
      </div>
      {on && (
        <label className="flex items-center gap-1.5 text-[13px] text-secondary-foreground">
          <span aria-hidden="true">{w.about}</span>
          <Input
            name="expectedWeightKg"
            inputMode="decimal"
            required
            autoComplete="off"
            className="w-18 text-right tabular-nums"
            aria-label={w.expected}
            value={kg}
            aria-invalid={parsed === "invalid"}
            placeholder={w.placeholder}
            onChange={(event) => setKg(event.target.value)}
          />
          <span aria-hidden="true">kg</span>
        </label>
      )}
      {on && parsed === "invalid" && (
        <p role="alert" className="mt-1 basis-full text-[13px] text-destructive">{w.invalid}</p>
      )}
    </div>
  );
}
