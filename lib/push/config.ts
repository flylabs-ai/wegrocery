import { createHash } from "node:crypto";
import { decodeKey } from "./subscription";
import { pushKeys as kitPushKeys, resolveTransport as resolveKitTransport, type TransportPolicy } from "@/lib/web-push/config";

type Env = Record<string, string | undefined>;
export type PushState = "off" | "simulated" | "live" | "misconfigured";

function vapidInput(env: Env) {
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT };
}

export function pushKeys(env: Env = process.env) {
  return kitPushKeys(vapidInput(env));
}

export function vapidFingerprint(env: Env): string | null {
  const key = decodeKey(env.VAPID_PUBLIC_KEY?.trim() ?? "", 65);
  return key ? createHash("sha256").update(key).digest("hex").slice(0, 8) : null;
}

function httpsOrigin(value: string | undefined): string | null {
  if (!value || !/^https:\/\/[^/\s?#\\]+\/?$/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.origin;
  } catch {
    return null;
  }
}

function segregatedOriginMatches(env: Env): boolean {
  const wanted = httpsOrigin(env.PUSH_SEGREGATED_ORIGIN);
  if (!wanted) return false;
  // On Vercel only its own deployment and branch addresses count: they cannot
  // be inherited from Production, unlike APP_BASE_URL. The branch address is
  // stable across deploys of a branch (e.g. staging), the deployment one is not.
  const onVercel = Boolean(env.VERCEL_URL || env.VERCEL_BRANCH_URL)
    || env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview";
  const candidates = onVercel
    ? [env.VERCEL_URL, env.VERCEL_BRANCH_URL].map((host) => (host?.trim() ? httpsOrigin(`https://${host.trim()}`) : null))
    : [httpsOrigin(env.APP_BASE_URL)];
  return candidates.some((origin) => origin !== null && origin === wanted);
}

function allowsLive(env: Env): boolean {
  return env.PUSH_TRANSPORT === "live" && environmentAllowed(env);
}

function environmentAllowed(env: Env): boolean {
  if (env.VERCEL_ENV === "production" && env.DEMO_MODE !== "true") return true;
  return segregatedOriginMatches(env) && Boolean(pilotMembers(env)?.length);
}

function pilotMembers(env: Env): string[] | undefined {
  return env.PUSH_PILOT_MEMBER_IDS?.split(",").map((id) => id.trim()).filter(Boolean);
}

export function transportPolicy(env: Env, personId: string): TransportPolicy {
  const pilot = pilotMembers(env);
  return {
    requested: env.PUSH_TRANSPORT === "live",
    environmentAllowed: environmentAllowed(env),
    recipientAllowed: !pilot || pilot.includes(personId),
    vapid: vapidInput(env),
  };
}

export function resolveTransport(env: Env, personId: string): "live" | "simulated" {
  return resolveKitTransport(transportPolicy(env, personId)).mode;
}

export function pushState(env: Env = process.env): PushState {
  if (!env.VAPID_PUBLIC_KEY && !env.VAPID_PRIVATE_KEY && !env.VAPID_SUBJECT && env.PUSH_TRANSPORT !== "live") {
    return "off";
  }
  if (!pushKeys(env)) return "misconfigured";
  if (env.PUSH_TRANSPORT === "off") return "off";
  return allowsLive(env) && pilotMembers(env)?.length !== 0 ? "live" : "simulated";
}
