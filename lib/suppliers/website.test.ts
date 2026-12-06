import { describe, expect, test } from "vitest";
import { normalizeWebsite, websiteHost } from "./website";

describe("normalizeWebsite", () => {
  test("empty is no website", () => {
    expect(normalizeWebsite("")).toEqual({ ok: true, value: null });
    expect(normalizeWebsite("   ")).toEqual({ ok: true, value: null });
    expect(normalizeWebsite(null)).toEqual({ ok: true, value: null });
  });

  test("keeps an https address, normalized", () => {
    expect(normalizeWebsite(" https://Example.com/miele?x=1 ")).toEqual({ ok: true, value: "https://example.com/miele?x=1" });
    expect(normalizeWebsite("HTTPS://example.com")).toEqual({ ok: true, value: "https://example.com/" });
  });

  test("adds https:// to a bare host", () => {
    expect(normalizeWebsite("www.example.it")).toEqual({ ok: true, value: "https://www.example.it/" });
    expect(normalizeWebsite("example.it/chi-siamo")).toEqual({ ok: true, value: "https://example.it/chi-siamo" });
  });

  test("refuses plain http with its own reason", () => {
    expect(normalizeWebsite("http://example.com")).toEqual({ ok: false, reason: "http" });
  });

  test.each([
    "javascript:alert(1)",
    "mailto:a@example.com",
    "data:text/html,hi",
    "ftp://example.com",
    "https://user:pw@example.com",
    "https://example.com:8443",
    "https://localhost",
    "https://intranet",
    "https://192.168.1.10",
    "https://[::1]",
    "https://exa mple.com",
    "example",
    `https://example.com/${"a".repeat(300)}`,
  ])("refuses %s", (value) => {
    expect(normalizeWebsite(value).ok).toBe(false);
  });
});

describe("websiteHost", () => {
  test("drops www.", () => {
    expect(websiteHost("https://www.example.it/a")).toBe("example.it");
    expect(websiteHost("https://shop.example.it/")).toBe("shop.example.it");
  });
});
