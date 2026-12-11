export const NOTIFICATION_VIEW_COOKIE = "notif_view";

/** "date" unless the address (?vista=ciclo) or the last choice says by cycle. */
export function notificationView(wanted: string | undefined): "date" | "cycle" {
  return wanted === "ciclo" || wanted === "cycle" ? "cycle" : "date";
}
