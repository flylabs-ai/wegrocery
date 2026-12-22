"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { Sheet } from "@/components/app-ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setDemoBrandAction } from "@/lib/demo/actions";
import { DEMO_COLORS, DEMO_NAME_MAX, type DemoBrand } from "@/lib/demo/brand";
import { t } from "@/lib/i18n";

/** "See it with your name": the sheet that dresses this browser's demo. */
export function DemoBrandButton({ current, className }: { current: DemoBrand | null; className?: string }) {
  const id = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current?.name ?? "");
  const [color, setColor] = useState(current?.color ?? DEMO_COLORS[0]);
  const [pending, startTransition] = useTransition();
  const s = t.demo.brand;

  function save(value: DemoBrand | null) {
    startTransition(async () => {
      const { ok } = await setDemoBrandAction(value);
      if (!ok) return;
      if (!value) setName("");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {s.open}
      </button>
      <Sheet open={open} onRequestClose={() => setOpen(false)} title={s.title} subtitle={s.hint} size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save({ name, color });
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor={`${id}-name`}>{s.name}</Label>
            <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={DEMO_NAME_MAX} required placeholder={s.placeholder} />
          </div>
          <fieldset>
            <legend className="text-[13px] font-semibold text-foreground">{s.color}</legend>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {DEMO_COLORS.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  aria-label={s.colorNames[i]}
                  aria-pressed={color === c}
                  onClick={() => setColor(c)}
                  style={{ backgroundColor: c }}
                  className={`flex size-11 items-center justify-center rounded-full border-2 ${color === c ? "border-foreground" : "border-transparent"}`}
                >
                  {color === c && (
                    <span className="flex size-5 items-center justify-center rounded-full bg-card text-foreground">
                      <Check aria-hidden className="size-3.5" />
                    </span>
                  )}
                </button>
              ))}
              <input type="color" aria-label={s.otherColor} title={s.otherColor} value={color} onChange={(e) => setColor(e.target.value)} className="size-11 cursor-pointer rounded-xl border border-input bg-card p-1" />
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending} className="flex-1">
              {s.save}
            </Button>
            {current && (
              <Button variant="outline" disabled={pending} onClick={() => save(null)}>
                {s.reset}
              </Button>
            )}
          </div>
        </form>
      </Sheet>
    </>
  );
}
