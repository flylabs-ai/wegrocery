import { expect, it } from "vitest";
import { closingMessage } from "./settlement-mail";

const costs = { account: "a", products: 2000, adjustments: -250, shipping: 150, handling: 0, pending: 0, refunded: 300 };

it("keeps card refunds out of the cost and omits zero charges", () => {
  const result = closingMessage(costs, 0, "");
  expect(result.body).toContain("19.00");
  expect(result.sections[0].rows?.map((row) => row.value)).toEqual([
    expect.stringContaining("20.00"), expect.stringMatching(/^-.*2\.50$/), expect.stringContaining("1.50"),
  ]);
  expect(result.sections[0].total?.value).toContain("19.00");
  expect(result.facts).toEqual([expect.stringContaining("3.00")]);
});

it("combines a due action with the summary and distinguishes pending refunds", () => {
  const result = closingMessage({ ...costs, pending: 220, refunded: 0 }, 400, "Pay now");
  expect(result.sections.at(-1)?.bullets).toContain("Pay now");
  expect(result.facts).toEqual([expect.stringContaining("4.00"), expect.stringMatching(/in progress.*2.20/)]);
});
