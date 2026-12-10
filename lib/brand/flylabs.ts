import { flylabsHref } from "@/components/by-flylabs";
import type { BrandConfig } from "./types";

// Where the "by flylabs.ai" signature links (Playbook 2.11): WeGrocery's page
// on flylabs.ai in the group's language (https://www.flylabs.ai/<locale>/wegrocery).
export const FLYLABS_PRODUCT_SLUG: string | undefined = "wegrocery";

export function flylabsProductUrl(locale: BrandConfig["locale"]): string {
  return flylabsHref(locale, FLYLABS_PRODUCT_SLUG);
}
