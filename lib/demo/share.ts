// What a link to the public demo looks like in a chat (WhatsApp, Slack,
// email): what the app does, in the demo's language, with its own picture.
// Every other deployment keeps the group's name, description and logo.
import type { Metadata } from "next";
import { brand } from "@/lib/brand";
import { t } from "@/lib/i18n";

export function demoShare(): Pick<Metadata, "description" | "openGraph" | "twitter"> {
  if (process.env.DEMO_MODE !== "true") return {};
  const { title, points } = t.demo.login;
  const description = `${points.join(" ")} ${t.demo.share}`;
  const image = { url: `/demo/share-${brand.locale === "it" ? "it" : "en"}.png`, width: 1200, height: 630, alt: title };
  return {
    description,
    openGraph: { type: "website", siteName: "WeGrocery", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
