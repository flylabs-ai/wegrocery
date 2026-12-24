import { brand } from "@/lib/brand";
import type { BrandConfig } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/lib/i18n/format";
import { formatPickupSlot } from "@/lib/i18n/deadline";
import { getAppBaseUrl } from "./base-url";
import { orderTotalLine, type OrderTotal } from "@/lib/suppliers/order-sheet";
import { emailSectionsText, type EmailSection } from "@/lib/notifications/email-sections";

type SupplierEmailInput = {
  cycleTitle: string;
  pickupDate: Date | null;
  grandTotal: number;
  productCount: number;
  memberCount: number;
  /** The products of a "Solo totali" order: listed in the text, with no word on the members. */
  totals?: readonly OrderTotal[];
};

// A pickup with no time (stored at 00:00) shows the day alone, not "00:00".
const formatPickup = (d: Date): string => formatPickupSlot(d, null, true);

// `identity`: the brand in force (getBrand), the brand JSON when omitted.
export function supplierOrderEmail(input: SupplierEmailInput, identity: Pick<BrandConfig, "appName" | "orgName"> = brand): {
  subject: string;
  text: string;
} {
  const { cycleTitle, pickupDate, grandTotal, productCount, memberCount } = input;
  const subject = t.email.supplierOrderSubject(identity.orgName, cycleTitle);
  const pickupStr = pickupDate ? formatPickup(pickupDate) : null;
  const grandTotalStr = formatMoney(grandTotal);
  if (input.totals) {
    return {
      subject,
      text: t.email.supplierOrderTotalsBody({
        orgName: identity.orgName,
        cycleTitle,
        grandTotal: grandTotalStr,
        productCount: input.totals.length,
        lines: input.totals.map((p) => `• ${orderTotalLine(p)}`).join("\n"),
      }),
    };
  }
  const text = t.email.supplierOrderBody({
    appName: identity.appName,
    orgName: identity.orgName,
    cycleTitle,
    pickupDate: pickupStr,
    grandTotal: grandTotalStr,
    productCount,
    memberCount,
  });
  return { subject, text };
}

// Generic member-facing notification email. Reuses the already-localized
// title/body of the in-app notification so there is a single source of copy;
// appends a CTA to the relevant page and a manage-preferences link when a base
// URL is configured, then the org signature. Links are omitted (not broken)
// when no base URL is available.
export function notificationEmail(
  input: {
    title: string;
    body: string;
    href?: string | null;
    /** The key facts, "Label: value", boxed above the sentence (kit email 2.1). */
    facts?: readonly string[] | null;
    /** Amounts summary and next steps under the sentence (kit email 2.2). */
    sections?: readonly EmailSection[] | null;
  },
  identity: Pick<BrandConfig, "appName" | "orgName"> = brand,
): { subject: string; text: string; heading: string } {
  const baseUrl = getAppBaseUrl();
  const subject = t.email.notificationSubject(identity.appName, input.title);

  const facts = (input.facts ?? []).map((f) => f.replace(/\s+/g, " ").trim()).filter(Boolean);
  const lines: string[] = [];
  if (facts.length > 0) lines.push(facts.map((f) => `> ${f}`).join("\n"), "");
  lines.push(input.body, "");
  for (const section of emailSectionsText(input.sections)) lines.push(section, "");
  if (baseUrl && input.href) {
    lines.push(t.email.notificationCta(`${baseUrl}${input.href}`), "");
  }
  if (baseUrl) {
    lines.push(t.email.notificationManagePrefs(`${baseUrl}/profilo/notifiche`), "");
  }
  lines.push(t.email.notificationFooter(identity.orgName));

  // heading: the title on top of the HTML card (lib/email/layout.ts).
  return { subject, text: lines.join("\n"), heading: input.title };
}
