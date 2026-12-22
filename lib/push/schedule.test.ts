import { expect, it } from "vitest";
import { crons, schedules as vercelSchedules } from "../../vercel.json";

it("keeps hourly recovery and a retry after each reminder backoff", () => {
  const schedules = (route: string) =>
    crons.filter((job) => job.path === `/api/cron/${route}`).map((job) => job.schedule).sort();
  expect(schedules("draft-reminders")).toEqual(["0 17 * * *", "0 5 * * *"]);
  expect(schedules("push-deliveries")).toEqual(["17 17 * * *", "17 5 * * *"]);
  // GET, because the route has no POST and Vercel's default is POST.
  expect(vercelSchedules["push-deliveries-hourly"]).toEqual({
    schedule: "2 * * * *",
    path: "/api/cron/push-deliveries",
    requestMethod: "GET",
  });
});

// Vercel refuses the whole deploy on the free Hobby plan when an entry of
// `crons` runs more than once a day: anything more frequent goes in `schedules`.
it("keeps every cron job daily, so the app deploys on the Hobby plan", () => {
  for (const { schedule } of crons) expect(schedule).toMatch(/^\d+ \d+ \* \* \*$/);
});
