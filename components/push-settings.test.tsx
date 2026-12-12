import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { PushDeviceStatus, PushSettings } from "./push-settings";

vi.mock("@/lib/actions/push-consents", () => ({}));
vi.mock("@/lib/actions/push-devices", () => ({}));

it.each([
  ["ios", false],
  ["denied", false],
  ["off", true],
  ["incomplete", true],
  ["on", false],
] as const)("renders the %s state and its available action", (state, canEnable) => {
  const html = renderToStaticMarkup(<PushDeviceStatus state={state} busy={false} onEnable={() => {}} />);
  expect(html).toContain(t.notifications.push.states[state]);
  expect(html.includes(t.notifications.push.enable)).toBe(canEnable);
});

it.each([true, false])("shows the saved lock-screen preference (%s)", (initialShowDetails) => {
  const html = renderToStaticMarkup(<PushSettings publicKey="test" initialShowDetails={initialShowDetails} />);
  expect(html).toContain(t.notifications.push.showDetails);
  expect(html).toContain(t.notifications.push.showDetailsHint);
  expect(html).toContain(`aria-checked="${initialShowDetails}"`);
});
