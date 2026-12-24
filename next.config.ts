import type { NextConfig } from "next";
import { brandImagePatterns } from "./lib/brand/image-patterns";
import { securityHeaderRules } from "./lib/security/headers";

const nextConfig: NextConfig = {
  // `npm run verify`: no `next dev` badge over the page, no AGENTS.md rewritten.
  ...(process.env.VERIFY_BRIDGE ? { devIndicators: false as const, agentRules: false, experimental: { agentUpgrade: false as const } } : {}),
  poweredByHeader: false,
  // Keep unzipper's optional S3 client lazy. ExcelJS reads local workbooks only.
  serverExternalPackages: ["unzipper"],
  // On every path, pages, API routes and static files alike: see
  // lib/security/headers.ts for what each one is for.
  async headers() {
    return [
      ...securityHeaderRules(),
      ...["/sw.js", "/sw-core.js"].map((source) => ({
        source,
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      })),
    ];
  },
  images: {
    // Only the brand logo's own host, never a wildcard — see image-patterns.ts.
    remotePatterns: brandImagePatterns(process.env.NEXT_PUBLIC_BRAND_JSON),
  },
  // Next.js does not automatically include arbitrary fs.readFileSync targets
  // in the serverless build artifact. The /changelog and /guida pages read
  // CHANGELOG.md, CHANGELOG.it.md, NOVITA.md and NEWS.md at runtime (the
  // profile reads the digests for the "new" dot), so we explicitly list them
  // here to make sure Vercel ships them inside the lambda bundle.
  outputFileTracingIncludes: {
    "/changelog": ["./CHANGELOG.md", "./CHANGELOG.it.md", "./NOVITA.md", "./NEWS.md"],
    "/guida": ["./CHANGELOG.md", "./CHANGELOG.it.md", "./NOVITA.md", "./NEWS.md"],
    "/profilo": ["./NOVITA.md", "./NEWS.md"],
  },
};

export default nextConfig;
