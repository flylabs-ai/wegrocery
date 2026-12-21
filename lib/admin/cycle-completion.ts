import { sql } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";

export type Review = { id: string; revision: string };
export type Decision = {
  action: "external" | "verify" | "finish" | "history" | "reopen";
  items: Review[];
  collected?: boolean;
  checked?: boolean;
};

export function validDecision(d: Decision): boolean {
  return !!d && ["external", "verify", "finish", "history", "reopen"].includes(d.action)
    && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= (d.action === "history" ? 50 : 1)
    && d.items.every(i => i && typeof i.id === "string" && !!i.id && typeof i.revision === "string" && /^\d+$/.test(i.revision))
    && new Set(d.items.map(i => i.id)).size === d.items.length
    && (d.action !== "history" || d.checked === true)
    && (d.action !== "history" && d.action !== "finish" || d.collected === true);
}

// One lock order, one revision check per cycle. A stale selection changes no rows.
// The manager attests physical pickup even if individual marks were never entered.
export async function recordDecision(db: ReturnType<typeof getDb>, d: Decision, email: string, levels: string[]) {
  if (!validDecision(d) || !levels.length) return false;
  const change = {
    external: sql`supplier_external_at = now()`,
    verify: sql`delivery_verified_at = now(), delivery_legacy = false`,
    finish: sql`completed_at = now(), delivery_legacy = false`,
    history: sql`delivery_verified_at = COALESCE(delivery_verified_at, now()), completed_at = now(), delivery_legacy = false`,
    reopen: sql`completed_at = NULL, delivery_verified_at = NULL, delivery_legacy = false`,
  }[d.action];
  const condition = {
    external: sql`c.supplier_external_at IS NULL AND (c.status = 'closed' OR (c.status = 'open' AND c.order_close_at <= now()))`,
    verify: sql`c.status = 'closed' AND c.delivery_verified_at IS NULL`,
    finish: sql`c.status = 'closed' AND c.delivery_verified_at IS NOT NULL`,
    history: sql`c.status = 'closed' AND c.delivery_legacy`,
    reopen: sql`c.status = 'closed'`,
  }[d.action];
  const { rows } = await db.execute(sql`
    WITH requested AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(d.items)}::jsonb) AS x(id text, revision text)
    ), locked AS MATERIALIZED (
      SELECT c.cycle_id FROM order_cycles c JOIN requested r ON c.cycle_id = r.id
      WHERE c.xmin::text = r.revision AND c.access_level IN (${sql.join(levels.map(v => sql`${v}`), sql`, `)})
        AND (c.completed_at IS NOT NULL) = ${d.action === "reopen"} AND ${condition}
      ORDER BY c.cycle_id FOR UPDATE OF c
    ), changed AS (
      UPDATE order_cycles SET ${change}
      WHERE cycle_id IN (SELECT cycle_id FROM locked) AND (SELECT count(*) FROM locked) = ${d.items.length}
      RETURNING cycle_id
    )
    INSERT INTO audit_log (audit_id, user_email, action, entity_type, entity_id, payload_json, created_at)
    SELECT gen_random_uuid()::text, ${email}, ${"cycle_delivery_" + d.action}, 'cycle', cycle_id,
      ${JSON.stringify({ collected: d.collected === true, checked: d.checked === true || d.action === "verify" })}, now()
    FROM changed RETURNING entity_id
  `);
  return rows.length === d.items.length;
}
