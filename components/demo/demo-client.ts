import { prepareTourStepAction } from "@/lib/demo/actions";
import { TOUR_STEPS, TOUR_STORAGE_KEY, tourPlace, type DemoProfile, type TourPlace } from "@/lib/demo/tour";

/** Signs in as one of the demo's two profiles; false when the server refuses. */
export async function demoSignIn(profile: DemoProfile): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/demo/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profile }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function readTourRaw(): string | null {
  try {
    return window.sessionStorage.getItem(TOUR_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeTour(place: TourPlace | null) {
  try {
    if (place === null) window.sessionStorage.removeItem(TOUR_STORAGE_KEY);
    else window.sessionStorage.setItem(TOUR_STORAGE_KEY, tourPlace(place));
  } catch {
    // Private mode: the step's page still opens, without the bar.
  }
}

/** Opens a step as its profile. False when the sign-in failed: nothing moved. */
export async function openTourStep(step: number): Promise<boolean> {
  const { profile } = TOUR_STEPS[step];
  // Another visitor may have closed the step's cycle: the server puts it back
  // or says which one to open. If it cannot, the step's own page still opens.
  const href = (await prepareTourStepAction(step).catch(() => null)) ?? TOUR_STEPS[step].href;
  if (!(await demoSignIn(profile))) return false;
  storeTour({ step, href });
  // A full navigation on purpose: the session may have changed person.
  window.location.assign(href);
  return true;
}
