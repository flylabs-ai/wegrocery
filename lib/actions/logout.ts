"use server";

import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { removePushDeviceAction } from "./push-devices";

// Run the guarded removal on the server while the old session still identifies
// the person. A stalled or failed device lookup must not prevent sign-out.
export async function signOutAction(endpoint?: string): Promise<void> {
  if (typeof endpoint === "string") {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        removePushDeviceAction(endpoint),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, 2000); }),
      ]);
    } catch {
      // The session may already have expired.
    } finally {
      clearTimeout(timer);
    }
  }
  await signOut();
  redirect("/login");
}
