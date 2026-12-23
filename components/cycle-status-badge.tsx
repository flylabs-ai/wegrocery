import { Ban, CalendarDays, CheckCheck, Lock, LockOpen, Package, PackageCheck, PencilLine, Truck } from "lucide-react";
import type { HistoryBadge } from "@/lib/cycle-history";
import { Badge } from "@/components/ui/badge";

type Status = HistoryBadge | "draft" | "planned" | "delivery";

// Red is only for a cancelled cycle: a closed one is a normal step, amber
// while it is being delivered and neutral once there is nothing left to do.

const styles = {
  draft: { variant: "default", icon: PencilLine },
  planned: { variant: "brand", icon: CalendarDays },
  open: { variant: "success", icon: LockOpen },
  closed: { variant: "default", icon: Lock },
  delivery: { variant: "warning", icon: Truck, className: "text-warning-text" },
  cancelled: { variant: "destructive", icon: Ban, className: "bg-card border-destructive" },
  toPickUp: { variant: "warning", icon: Package, className: "text-warning-text" },
  pickedUp: { variant: "default", icon: PackageCheck, className: "bg-collected-bg text-collected" },
  done: { variant: "default", icon: CheckCheck },
} as const;

export function CycleStatusBadge({ status, children }: { status: Status; children: string }) {
  const style = styles[status];
  const Icon = style.icon;
  return (
    <Badge variant={style.variant} className={"className" in style ? style.className : undefined}>
      <Icon aria-hidden="true" className="size-3.5" />
      {children}
    </Badge>
  );
}
