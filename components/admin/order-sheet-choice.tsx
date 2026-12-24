"use client";

import { labelClass } from "@/components/app-ui/label";
import { t } from "@/lib/i18n";
import type { OrderSheet } from "@/lib/suppliers/order-sheet";

/** "Solo totali" or "Per socio": what the supplier receives, with what it means. */
export function OrderSheetChoice({
  value,
  onChange,
  name,
  disabled,
}: {
  value: OrderSheet;
  onChange: (value: OrderSheet) => void;
  name: string;
  disabled?: boolean;
}) {
  const s = t.admin.orderSheet;
  return (
    <fieldset disabled={disabled}>
      <legend className={labelClass}>{s.label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {(["totals", "members"] as const).map((option) => (
          <label
            key={option}
            className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 ${
              value === option ? "border-primary bg-primary-bg" : "border-border bg-card"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-foreground">{s[option]}</span>
              <span className="block text-label text-secondary-foreground">{option === "totals" ? s.totalsHint : s.membersHint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
