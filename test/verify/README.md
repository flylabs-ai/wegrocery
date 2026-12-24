# Verify

What `npm run verify` runs; how and when to use it is in `.claude/skills/verify/SKILL.md`.

- `app.mjs`: throwaway Postgres (the real migrations, the demo seed), a bridge that speaks Neon's HTTP protocol, `next dev` on port 3000 with every known variable blanked, then the pages or your script.
- `network.cjs`: loaded before Next in every process. Neon calls go to the bridge, every other outside call except Google Fonts is refused and logged.
- `pages.mjs`: status, script errors, sideways scrolling and screenshots.
