import { asc, isNull } from "drizzle-orm";
import type { getDb } from "@/lib/db/client";
import { members } from "@/lib/db/schema";
import { t } from "@/lib/i18n";

type Person = { memberId: string; fullName: string };

const key = (name: string) => name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * "Solo nomi" on the supplier's sheet: the first name alone, with a number
 * when more than one person of the group has it (Anna 1, Anna 2). Counted over
 * the whole group in the order they joined, not over the cycle, so a person
 * keeps the same label from one order to the next.
 */
export function shortNames(people: readonly Person[]): Map<string, string> {
  // A name still to be filled in can be an email address: never sent out.
  const first = (p: Person) => {
    const word = p.fullName.trim().split(/\s+/)[0] ?? "";
    return !word || p.fullName.includes("@") ? t.csv.columnMember : word;
  };
  const total = new Map<string, number>();
  for (const p of people) total.set(key(first(p)), (total.get(key(first(p))) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(
    people.map((p) => {
      const name = first(p);
      const n = (seen.get(key(name)) ?? 0) + 1;
      seen.set(key(name), n);
      return [p.memberId, (total.get(key(name)) ?? 1) > 1 ? `${name} ${n}` : name];
    }),
  );
}

/** Every person's label, accounts absorbed by a merge aside. */
export async function readShortNames(db: ReturnType<typeof getDb>): Promise<Map<string, string>> {
  return shortNames(
    await db
      .select({ memberId: members.memberId, fullName: members.fullName })
      .from(members)
      .where(isNull(members.mergedInto))
      .orderBy(asc(members.createdAt), asc(members.memberId)),
  );
}
