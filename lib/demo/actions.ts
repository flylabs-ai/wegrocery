"use server";

import { cookies } from "next/headers";
import { DEMO_BRAND_COOKIE, parseDemoBrand } from "./brand";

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
