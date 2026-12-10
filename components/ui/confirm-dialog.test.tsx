import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmDialog, ConfirmActions } from "./confirm-dialog";
describe("ConfirmDialog", () => {
  it("renders safely when closed, without a global request listener", () => expect(renderToStaticMarkup(<ConfirmDialog open={false} title="Confirm" confirmLabel="Continue" cancelLabel="Cancel" closeLabel="Close" onConfirm={() => undefined} onCancel={() => undefined} />)).toBe(""));
  it("requires app labels and keeps cancel enabled while submit is pending", () => {
    const html = renderToStaticMarkup(<ConfirmActions confirmLabel="Delete" cancelLabel="Keep" danger pending onConfirm={() => undefined} onCancel={() => undefined} />);
    expect(html).toContain("Delete"); expect(html).toContain("Keep"); expect(html).toMatch(/<button[^>]*disabled=""/); expect(html).toContain("bg-destructive text-destructive-foreground"); expect(html).not.toContain("bg-danger-bg"); expect(html).toContain('type="button"');
  });
  it("can recommend the cancel answer: it gets the filled button, confirm the outline", () => {
    const html = renderToStaticMarkup(<ConfirmActions confirmLabel="Notify" cancelLabel="Don't notify" recommended="cancel" onConfirm={() => undefined} onCancel={() => undefined} />);
    const [cancel, confirm] = html.split("</button>");
    expect(cancel).toContain("Don&#x27;t notify"); expect(cancel).not.toContain("border-input");
    expect(confirm).toContain("Notify"); expect(confirm).toContain("border-input");
  });
});
