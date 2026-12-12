export type HistoryTab = "ordini" | "movimenti";

export function shouldScrollToCycle(target: string | null, tab: HistoryTab): target is string {
  return target !== null && tab === "ordini";
}
