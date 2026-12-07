"use client";

import { useEffect } from "react";

// Rendered by the /changelog page with the newest digest's date: opening the
// page turns off the "new" badge in the menu (hasUnseenNews in lib/news.ts).
// A cookie, not the database: losing it only shows the badge once more.
//
// FlyLabs Kit registry module `changelog` 2.0. Copy it to components/news-seen.tsx.
// Same value as NEWS_SEEN_COOKIE in lib/news.ts, written here so this client
// component does not pull node:fs into the browser bundle.
const NEWS_SEEN_COOKIE = "news_seen";

export function NewsSeen({ latest }: { latest: string | undefined }) {
  useEffect(() => {
    if (!latest) return;
    const oneYear = 60 * 60 * 24 * 365;
    document.cookie = `${NEWS_SEEN_COOKIE}=${latest}; Path=/; Max-Age=${oneYear}; SameSite=Lax`;
  }, [latest]);
  return null;
}
