import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CycleStatusBadge } from "./cycle-status-badge";

it.each([
  ["draft", "bg-secondary", "text-secondary-foreground"],
  ["planned", "bg-primary-bg", "text-primary-text"],
  ["open", "bg-success-bg", "text-success"],
  ["closed", "bg-secondary", "text-secondary-foreground"],
  ["delivery", "bg-warning-bg", "text-warning-text"],
  ["cancelled", "bg-card", "text-destructive"],
  ["toPickUp", "bg-warning-bg", "text-warning-text"],
  ["pickedUp", "bg-collected-bg", "text-collected"],
  ["done", "bg-secondary", "text-secondary-foreground"],
] as const)("renders %s with its status colours and a labelled icon", (status, background, foreground) => {
  const html = renderToStaticMarkup(<CycleStatusBadge status={status}>{status}</CycleStatusBadge>);
  const classes = html.match(/class="([^"]+)"/)?.[1].split(" ");
  expect(classes).toContain(background);
  expect(classes).toContain(foreground);
  expect(html).toContain('aria-hidden="true"');
  expect(html).toContain(`</svg>${status}</span>`);
});
