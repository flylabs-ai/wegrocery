import { TOUR_STEPS, TOUR_STORAGE_KEY, type DemoProfile } from "@/lib/demo/tour";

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

export function storeTour(step: number | null) {
  try {
    if (step === null) window.sessionStorage.removeItem(TOUR_STORAGE_KEY);
    else window.sessionStorage.setItem(TOUR_STORAGE_KEY, String(step));
  } catch {
    // Private mode: the step's page still opens, without the bar.
  }
}

/** Opens a step as its profile. False when the sign-in failed: nothing moved. */
export async function openTourStep(step: number): Promise<boolean> {
  const { profile, href } = TOUR_STEPS[step];
  if (!(await demoSignIn(profile))) return false;
  storeTour(step);
  // A full navigation on purpose: the session may have changed person.
  window.location.assign(href);
  return true;
}
