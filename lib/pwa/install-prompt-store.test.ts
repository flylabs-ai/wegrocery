import { describe, expect, it } from "vitest";
import { INSTALL_PROMPT_STATE_EVENT, subscribeInstallPromptState } from "./install-prompt-store";

describe("subscribeInstallPromptState", () => {
  it("notifies subscribers and stops after cleanup", () => {
    const target = new EventTarget();
    let changes = 0;
    const unsubscribe = subscribeInstallPromptState(target, () => changes++);

    target.dispatchEvent(new Event(INSTALL_PROMPT_STATE_EVENT));
    unsubscribe();
    target.dispatchEvent(new Event(INSTALL_PROMPT_STATE_EVENT));

    expect(changes).toBe(1);
  });
});
