import { expect, it } from "vitest";
import { granted, mailDay } from "./daily-cap";

it("allocates only the remaining places and always admits sign-in", () => {
  expect(granted(93, 5, 90, "normal")).toBe(2);
  expect(granted(94, 1, 90, "normal")).toBe(0);
  expect(granted(105, 5, 90, "auth")).toBe(5);
});

it("changes the counter key at UTC midnight", () => {
  expect(mailDay(new Date("2026-12-19T00:59:59+01:00"))).toBe("mail-day:2026-12-18");
  expect(mailDay(new Date("2026-12-19T01:00:00+01:00"))).toBe("mail-day:2026-12-19");
});
