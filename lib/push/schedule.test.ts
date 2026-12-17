import { expect, it } from "vitest";
import { crons } from "../../vercel.json";

it("keeps hourly recovery and a retry after each reminder backoff", () => {
  const schedules = (route: string) =>
    crons.filter((job) => job.path === `/api/cron/${route}`).map((job) => job.schedule).sort();
  expect(schedules("draft-reminders")).toEqual(["0 17 * * *", "0 5 * * *"]);
  expect(schedules("push-deliveries")).toEqual(["17 5,17 * * *", "2 * * * *"]);
});
