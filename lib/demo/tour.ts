// "One cycle in 90 seconds": the public demo's guided walk through one order,
// first as a member and then as an admin. Pure: the bar that shows it is
// components/demo/demo-tour.tsx, the texts are t.demo.tour.steps, in order.

/**
 * Fixed by scripts/seed-demo.ts, so a step can open that very cycle. When a
 * visitor has closed or cancelled it, lib/demo/restore.ts gives the step another.
 */
export const DEMO_OPEN_CYCLE_ID = "cyc_demo_open";
export const DEMO_DELIVERY_CYCLE_ID = "cyc_demo_delivery";

export type DemoProfile = "user" | "admin";
export type TourStep = { profile: DemoProfile; href: string };

export const TOUR_STEPS: readonly TourStep[] = [
  { profile: "user", href: `/ordine?cycleId=${DEMO_OPEN_CYCLE_ID}` },
  { profile: "user", href: "/storico?tab=movimenti" },
  { profile: "admin", href: `/admin?tab=ciclo&view=ordini&cycle=${DEMO_OPEN_CYCLE_ID}` },
  { profile: "admin", href: `/admin?tab=ciclo&view=fornitore&cycle=${DEMO_DELIVERY_CYCLE_ID}` },
  { profile: "admin", href: "/admin?tab=cassa" },
];

export const TOUR_STORAGE_KEY = "wegrocery_demo_tour";

/** A step's page on another cycle than the seeded one. */
export function tourHref(href: string, cycleId: string): string {
  return href.replace(/(cycle(?:Id)?=)[^&]*/, `$1${cycleId}`);
}

export type TourPlace = { step: number; href: string };

/** What the browser keeps: the step and the page it opened, "2 /admin?tab=...". */
export function tourPlace({ step, href }: TourPlace): string {
  return `${step} ${href}`;
}

/** The stored place, or null: no tour, or a value from an older version. */
export function parseTourPlace(raw: string | null): TourPlace | null {
  const [, number, href] = /^(\d+) (\/\S*)$/.exec(raw ?? "") ?? [];
  const step = Number(number);
  return href && step < TOUR_STEPS.length ? { step, href } : null;
}

/** Whether the page on screen is the step's: same path and same tab. */
export function onTourPage(href: string, pathname: string, search: string): boolean {
  const [path, query = ""] = href.split("?");
  if (pathname !== path) return false;
  const now = new URLSearchParams(search);
  return [...new URLSearchParams(query)].every(([k, v]) => now.get(k) === v);
}
