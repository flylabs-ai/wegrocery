import { describe, expect, it } from "vitest";
import { withoutStripeIds } from "./audit-payload";
import { csvCell, csvDialect, csvFile } from "./csv";
import { isSameOrigin } from "./same-origin";

const it_ = csvDialect("it");
const en = csvDialect("en");

describe("csvCell", () => {
  it("keeps numbers as numbers in the group's language", () => {
    expect(csvCell("-12.50", "decimal", it_)).toBe("-12,50");
    expect(csvCell("-12.50", "decimal", en)).toBe("-12.50");
    expect(csvCell("-3", "integer", it_)).toBe("-3");
  });

  it("puts an apostrophe before a text a spreadsheet would run", () => {
    for (const text of ["=1+1", "+39 333", "-5", "@SUM", "\tx", "'quoted"]) {
      expect(csvCell(text, "text", it_)).toBe(`'${text}`);
    }
    expect(csvCell("\rx", "text", it_)).toBe("\"'\rx\"");
    expect(csvCell("a=1", "text", it_)).toBe("a=1");
  });

  it("quotes only what needs it, by delimiter", () => {
    expect(csvCell("a;b", "text", it_)).toBe('"a;b"');
    expect(csvCell("a;b", "text", en)).toBe("a;b");
    expect(csvCell("a,b", "text", en)).toBe('"a,b"');
    expect(csvCell('say "hi"\nthere', "text", it_)).toBe('"say ""hi""\nthere"');
    expect(csvCell(null, "text", it_)).toBe("");
  });
});

it("csvFile starts with the BOM and ends every line with CRLF", () => {
  expect(csvFile({ a: "text", b: "decimal" }, [["x", "1.5"]], it_)).toBe("\ufeffa;b\r\nx;1,5\r\n");
});

it("withoutStripeIds hides Stripe's ids and keeps the app's", () => {
  const json = '{"webhookEndpointId":"we_1AbCdEfGhIjKlMnO","session":"cs_test_a1B2c3D4e5F6g7","paymentId":"pay_0123456789ab","entry":"led_0123456789abcdef"}';
  expect(withoutStripeIds(json)).toBe('{"webhookEndpointId":"[stripe]","session":"[stripe]","paymentId":"pay_0123456789ab","entry":"led_0123456789abcdef"}');
});

it("isSameOrigin accepts only the app's own pages", () => {
  const from = (origin?: string) => isSameOrigin(new Headers({ host: "app.example.org", ...(origin && { origin }) }));
  expect(from("https://app.example.org")).toBe(true);
  expect(from("https://evil.example.org")).toBe(false);
  expect(from("null")).toBe(false);
  expect(from()).toBe(false);
});
