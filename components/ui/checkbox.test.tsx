import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Checkbox } from "./checkbox";
it("Checkbox keeps native state, a square shape and a 44 px touch target", () => {
  const html = renderToStaticMarkup(<Checkbox disabled defaultChecked aria-label="Example" />);
  expect(html).toMatch(/disabled=""/); expect(html).toContain("border-input");
  expect(html).toContain("size-6"); expect(html).toContain("rounded-md");
  expect(html).not.toContain("--control-radius"); expect(html).toContain("pointer-coarse:after:size-11");
});
