// The life of an order cycle (order_cycles.status): draft → planned → open →
// closed, or cancelled once closed; it can start from any of the first three.
// A draft (drizzle/0062_draft_cycles.sql) is seen only by who manages the
// cycles: whatever members read names the statuses it shows, so a new status
// stays hidden until it is listed. A planned cycle (drizzle/0048_planned_cycles.sql)
// shows in the calendar and takes products, but members cannot order: every
// order write checks status = 'open'.

export type CycleStatus = "draft" | "planned" | "open" | "closed" | "cancelled";

/** Before the close: the cycle's terms (fee, deposit, product order) can still change. */
export const BEFORE_CLOSE_STATUSES = ["draft", "planned", "open"] as const;

/** Not open yet: no order, order draft or movement can sit on it, so it can be opened or deleted. */
export const NOT_OPEN_YET_STATUSES = ["draft", "planned"] as const;

export function isBeforeClose(status: string): boolean {
  return (BEFORE_CLOSE_STATUSES as readonly string[]).includes(status);
}

/** Whether a cycle is settled with the close behind it: closed or cancelled. */
export function isAfterClose(status: string): boolean {
  return status === "closed" || status === "cancelled";
}
