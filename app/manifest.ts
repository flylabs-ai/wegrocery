import type { MetadataRoute } from "next";
import { resolvePalette } from "@/lib/brand";
import { getBrand } from "@/lib/brand/get-brand";
import { pwaIcons } from "@/lib/pwa-icons";

// `launch_handler` is not in Next's Manifest type yet. Chromium only (Android, desktop); ignored elsewhere.
type WebManifest = MetadataRoute.Manifest & {
  launch_handler?: { client_mode: string[] };
};

export default async function manifest(): Promise<WebManifest> {
  const brand = await getBrand();
  return {
    name: brand.appName,
    short_name: brand.shortName,
    description: brand.description,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // A link opened from outside (email, chat) reuses the installed app's window instead of starting a second one.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    background_color: brand.theme.background ?? "#faf8f5",
    theme_color: resolvePalette(brand.theme).primary,
    icons: pwaIcons.manifest,
  };
}
