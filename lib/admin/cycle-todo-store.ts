export function parseDoneIds(raw: string | null): Set<string> {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}
