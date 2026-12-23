import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BarSeries, type BarPoint } from "./bar-series";

const point = (id: string, value: number): BarPoint => ({ id, value, label: `v${value}`, tick: id, title: `${id}: ${value}` });

it("gives a screen reader the caption and every value", () => {
  const html = renderToStaticMarkup(<BarSeries caption="Spend per cycle" points={[point("a", 10), point("b", 40), point("c", 20)]} />);
  expect(html).toContain("Spend per cycle");
  for (const title of ["a: 10", "b: 40", "c: 20"]) expect(html).toContain(`<span class="sr-only">${title}</span>`);
});

it("scales on the highest value and draws HTML, not a stretched SVG", () => {
  const html = renderToStaticMarkup(<BarSeries caption="Spend" points={[point("a", 10), point("b", 40), point("c", 20)]} />);
  expect(html.match(/height:[\d.]+%/g)).toEqual(["height:20.5%", "height:82%", "height:41%"]);
  expect(html).not.toContain("<svg");
});

it("survives no points and only zeros", () => {
  expect(renderToStaticMarkup(<BarSeries caption="Spend" points={[]} />)).toContain("Spend");
  expect(renderToStaticMarkup(<BarSeries caption="Spend" points={[point("a", 0)]} />)).toContain("height:1%");
});
