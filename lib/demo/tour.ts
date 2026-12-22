// "One cycle in 90 seconds": the public demo's guided walk through one order,
// first as a member and then as an admin. Pure: the bar that shows it is
// components/demo/demo-tour.tsx, the texts are t.demo.tour.steps, in order.

/** Fixed by scripts/seed-demo.ts, so a step can open that very cycle. */
export const DEMO_OPEN_CYCLE_ID = "cyc_demo_open";
export const DEMO_DELIVERY_CYCLE_ID = "cyc_demo_delivery";

export type DemoProfile = "user" | "admin";
export type TourStep = { profile: DemoProfile; href: string };

export const TOUR_STEPS: readonly TourStep[] = [
  { profile: "user", href: "/ordine" },
  { profile: "user", href: "/storico?tab=movimenti" },
  { profile: "admin", href: `/admin?tab=ciclo&view=ordini&cycle=${DEMO_OPEN_CYCLE_ID}` },
  { profile: "admin", href: `/admin?tab=ciclo&view=fornitore&cycle=${DEMO_DELIVERY_CYCLE_ID}` },
  { profile: "admin", href: "/admin?tab=cassa" },
];

export const TOUR_STORAGE_KEY = "wegrocery_demo_tour";

/** The stored step, or null: no tour, or a value from an older version. */
export function parseTourStep(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const step = Number(raw);
  return step < TOUR_STEPS.length ? step : null;
}

/** Whether the page on screen is the step's: same path and same tab. */
export function onTourPage(step: TourStep, pathname: string, search: string): boolean {
  const [path, query = ""] = step.href.split("?");
  if (pathname !== path) return false;
  const now = new URLSearchParams(search);
  return [...new URLSearchParams(query)].every(([k, v]) => now.get(k) === v);
}
