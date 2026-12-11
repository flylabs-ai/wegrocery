// The cycle a notification is about is the cycleId of its link
// ("/storico?cycleId=...", "/ordine?cycleId=..."): one place to read it, so
// the stored column (migration 0059) and the link never disagree.

export function cycleIdFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const query = href.split("#")[0].split("?")[1];
  if (!query) return null;
  const id = new URLSearchParams(query).get("cycleId");
  return id && id.trim() ? id : null;
}
