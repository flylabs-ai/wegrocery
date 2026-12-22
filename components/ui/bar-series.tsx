import { cn } from "./cn";

export type BarPoint = { id: string; value: number; label: string; tick: string; title: string };

/**
 * One value per event, in order, as HTML bars: they stretch with the page
 * without distorting text or shapes, unlike an SVG with a fixed viewBox. The
 * highest and the last bar carry their value; the rest is in the tooltip and
 * in the list a screen reader gets.
 */
export function BarSeries({ points, caption, className }: { points: BarPoint[]; caption: string; className?: string }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const peak = points.findIndex((p) => p.value === max);
  const last = points.length - 1;
  return (
    <figure className={className}>
      <figcaption className="sr-only">{caption}</figcaption>
      <ol className="flex h-44 items-stretch gap-1 border-b border-border sm:gap-2">
        {points.map((p, i) => (
          <li key={p.id} title={p.title} className="group flex min-w-0 flex-1 flex-col items-center justify-end">
            <span className="sr-only">{p.title}</span>
            <span
              aria-hidden
              className={cn(
                "mb-1 text-label font-semibold whitespace-nowrap text-foreground tabular-nums",
                i !== peak && i !== last && "invisible group-hover:visible",
                // Two values side by side would overlap on a phone.
                i === peak && peak === last - 1 && "max-sm:invisible",
              )}
            >
              {p.label}
            </span>
            <span
              aria-hidden
              className={cn("w-full max-w-10 rounded-t-sm", i === last ? "bg-primary" : "bg-primary/45")}
              style={{ height: `${max > 0 ? Math.max((p.value / max) * 82, 1) : 1}%` }}
            />
          </li>
        ))}
      </ol>
      <div aria-hidden className="mt-1.5 flex gap-1 text-label text-muted-foreground tabular-nums sm:gap-2">
        {points.map((p, i) => (
          <span key={p.id} className={cn("min-w-0 flex-1 text-center whitespace-nowrap", (last - i) % 3 !== 0 && "max-sm:invisible")}>
            {p.tick}
          </span>
        ))}
      </div>
    </figure>
  );
}
