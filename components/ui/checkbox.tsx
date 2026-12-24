"use client";
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { Check } from "lucide-react";
import { cn, focusClass } from "./cn";
import { useFieldControl } from "./field";
// A small square whatever the app's control radius: as tall and round as a field
// it reads as an empty radio button. A finger still gets 44 px, through ::after.
export function Checkbox({ className, ...rest }: Omit<CheckboxPrimitive.Root.Props, "className"> & { className?: string }) {
  const props = useFieldControl(rest);
  return (
    <CheckboxPrimitive.Root {...props} data-slot="checkbox" className={cn("relative flex size-6 shrink-0 items-center justify-center rounded-md border border-input bg-card text-foreground pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2 pointer-coarse:after:content-[''] data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive", focusClass, className)}>
      <CheckboxPrimitive.Indicator><Check aria-hidden="true" className="size-4" /></CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
