"use server";

import { cookies } from "next/headers";
import { brand } from "@/lib/brand";
import { getDb } from "@/lib/db/client";
import { reportError } from "@/lib/observability";
import { DEMO_BRAND_COOKIE, parseDemoBrand } from "./brand";
import { demoLocale } from "./data";
import { prepareTourStep } from "./restore";
import { TOUR_STEPS } from "./tour";

// The visitor's own name and colour in the public demo (lib/demo/brand.ts):
// only this browser's cookie, no member data and no database, so it needs no
// session, like the theme (app/theme-actions.ts). Refused outside the demo.
export async function setDemoBrandAction(input: unknown): Promise<{ ok: boolean }> {
  if (process.env.DEMO_MODE !== "true") return { ok: false };
  const jar = await cookies();
  if (input === null) {
    jar.delete(DEMO_BRAND_COOKIE);
    return { ok: true };
  }
  const value = parseDemoBrand(input);
  if (!value) return { ok: false };
  jar.set(DEMO_BRAND_COOKIE, JSON.stringify(value), {
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
  });
  return { ok: true };
}

/**
 * The page of a step of the guided tour, ready to be shown (lib/demo/restore.ts).
 * Called before the sign-in, so without a session; it takes only the step's
 * number and writes only fake data. Null outside the demo or on an error.
 */
export async function prepareTourStepAction(step: unknown): Promise<string | null> {
  if (process.env.DEMO_MODE !== "true") return null;
  if (typeof step !== "number" || !TOUR_STEPS[step]) return null;
  try {
    return await prepareTourStep(getDb(), step, demoLocale(brand.locale === "it" ? "it" : "en"), new Date());
  } catch (e) {
    reportError("demo tour step", e, { step });
    return null;
  }
}
