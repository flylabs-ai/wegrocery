import { expect, it } from "vitest";
import { incrementWindow } from "@/lib/auth/email-caps";
import { getDb } from "@/lib/db/client";
import { describeDb, makeScope } from "@/test/int/fixtures";
import { granted } from "./daily-cap";

describeDb("daily email budget", () => {
  const { prefix, sql } = makeScope("mail");
  it("allocates the last two places once across concurrent batches", async () => {
    const key = `mail-day:${prefix}`;
    const reserve = (amount: number) => incrementWindow(getDb(), key, 86400, amount);
    try {
      expect(await reserve(88)).toBe(88);
      const counts = await Promise.all([reserve(3), reserve(3)]);
      expect(counts.sort()).toEqual([91, 94]);
      expect(counts.map((n) => granted(n, 3, 90, "normal"))).toEqual([2, 0]);
    } finally {
      await sql`DELETE FROM auth_rate_limits WHERE key = ${key}`;
    }
  });
});
