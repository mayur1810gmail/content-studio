// Updates the project brief for Phase 8 (run once from the project root).
const fs = require("fs");
const p = "content-studio-project-brief.md";
let s = fs.readFileSync(p, "utf8");
const rep = (a, b) => {
  if (!s.includes(a)) throw new Error("not found: " + a.slice(0, 60));
  s = s.replace(a, b);
};
rep(
  "| Calendar | Schedule, streak",
  `| Comments inbox | Comments from YouTube, Instagram, Facebook, LinkedIn in one place; AI replies in my voice, approved before sending; brand deals flagged | Yes: Inbox page (Phase 8); paste works offline, fetch for connected accounts |
| Trends radar | What's hot for horror and cats (Google Trends, Reddit, competitors' YouTube); good ones → Ideas | Yes: Trends page (Phase 8); free public feeds, on click or daily |
| Channel voices | Tone, words to use / avoid and winning hooks per channel; learns from approvals, rejections and views | Yes: Voices page (Phase 8), added to every writing prompt |
| Hook lab | Title + thumbnail variants, thumbnail maker, pick the winner by numbers | Yes: Hook lab page (Phase 8) |
| Personal manager | Tasks, reminders, habits, notes, bills and personal money, next to content work; the Assistant adds them too | Yes: Personal page (Phase 8) + My day on Today |
| Phone & alerts | Install as an app, use it from my phone on home Wi-Fi, notifications when something needs me | Yes: Phone page, bell (Phase 8); off until I switch it on |
| Calendar | Schedule, streak`,
);
rep(
  "- Back end: Node, Express, TypeScript (`server/`), run with `tsx`. Listens on 127.0.0.1 only, so it is not reachable from the network.",
  "- Back end: Node, Express, TypeScript (`server/`), run with `tsx`. Listens on 127.0.0.1 only, so it is not reachable from the network (Phase 8: optional home-Wi-Fi access for paired phones with `LAN_ACCESS=yes`). Requests with a foreign Host header are refused (stops DNS-rebinding web pages from reaching the local API).",
);
rep(
  "- Keys stay in `.env`, never shared.",
  `- Phase 8: **inbox** (\`server/inbox.ts\`, prompt \`replies.md\`): pasted or fetched comments (YouTube commentThreads, Instagram and Facebook comments, read-only, on click); reply suggestions are an \`ai_task\`; sending uses comments.insert / Graph replies only with \`ALLOW_PUBLISHING=yes\` + a confirm. **Trends** (\`server/trends.ts\`, prompt \`trend-brief.md\`): a tiny RSS/Atom reader (no packages), https only, private and loopback addresses refused (also after redirects), 2 MB cap, generic User-Agent. **Voices** (\`server/voices.ts\`, prompts \`voice-learn.md\`, \`hooks.md\`): the voice block is added as \`{{voice}}\` to drafts, scriptwriter, captions, planner, post-plan, repurpose and replies prompts; ideas get a voice by keywords. **Personal** (\`server/personal.ts\`). **Notifications** (\`server/notifications.ts\`): checked every minute, each thing once. **Web Push** (\`server/push.ts\`): VAPID + aes128gcm with node:crypto only, keys made locally, only to browser push services, off unless \`ALLOW_PUSH=yes\`. **Phone access** (\`server/lan.ts\`): private addresses + a pairing code (6 digits, 5 minutes, one use, rate-limited) → HttpOnly SameSite=Strict cookie; pairing is laptop-only; optional https with an mkcert certificate. PWA: \`client/public\` (manifest, service worker that never caches API data, icons made by \`_dev/tools/make-icons.mjs\`); \`npm run build\` puts the app in \`dist/client\`, which the server serves.
- Keys stay in \`.env\`, never shared.`,
);
rep(
  "`chat_messages`; `ad_projects` has",
  "`chat_messages`, `comments`, `trend_sources`, `trends`, `trend_briefs`, `voices`, `hook_tests`, `tasks`, `habits`, `habit_logs`, `notes`, `bills`, `expenses`, `notifications`, `push_subscriptions`, `devices` (Phase 8); `ideas` has `voiceId` and `source`; `ad_projects` has",
);
rep(
  "pages/ (Today, Assistant, Flow, Ideas,",
  "pages/ (Today, Personal, Inbox, Assistant, Flow, Ideas,",
);
rep("Brands, Workflows, …), components/", "Brands, Trends, Voices, Hook lab, Workflows, Phone, …), components/ (Bell…)");
rep("flow.ts, slots.ts (Phase 7), settings.ts", "flow.ts, slots.ts (Phase 7), inbox.ts, trends.ts, voices.ts, personal.ts, notifications.ts, push.ts, lan.ts (Phase 8), settings.ts");
rep("post-plan, repurpose, chat\n", "post-plan, repurpose, chat, replies, trend-brief, voice-learn, hooks\n");
rep("  shared/       types used by both sides;", "  client/public/ manifest, service worker, icons (installable app)\n  shared/       types used by both sides;");
rep(
  "Needs a first real carousel and a first real workflow run |",
  `Needs a first real carousel and a first real workflow run |
| 8 | Pro (free by default) | Comments inbox, trends radar, channel voices + thumbnail maker + hook tests, personal manager, phone app + notifications | Comments answered in my voice, ideas come from trends, my day in one place, the phone tells me when I'm needed | **Built and tested with a stand-in AI and fake feed / Facebook / push servers**. Not live yet (my choice): needs real comments, a first trend fetch, and phone access switched on at home |`,
);
rep(
  "## 9. Working routine",
  `### What Phase 8 does
- **Inbox**: every comment in one list, brand deals first. Paste comments from any app (\`Name: comment\`, one per line; works offline), or **Fetch comments** on posts the app published (read-only, on click, connected accounts only; LinkedIn is paste-only because its comments API needs special approval). A free first pass flags brand deals, questions and spam. **Suggest replies** asks the AI once for all new comments, in the channel's voice and the commenter's language, and marks brand / question / praise / negative / spam. I edit, **Approve**, then **Copy** + **Mark sent**, or **Send** from the app (only with \`ALLOW_PUBLISHING=yes\` and a confirm; never twice). **Add to Brands** makes a lead with the comment on its timeline.
- **Trends**: a starter set (Google Trends India, r/nosleep, r/Thetruthishere, r/cats) or my own sources: subreddits, competitors' YouTube channels, any https RSS. Each item gets a score (fits my niches + fresh + reach) and a niche (horror / cats / each voice's keywords, English and Hindi words). **Only my niches** hides the rest. **+ Idea** saves one to the Ideas inbox with the right voice. **Competitors** shows each channel's best videos of the month by views per day, with outliers marked. **Ideas from trends** asks the AI for fresh angles; they land in Ideas. Daily fetch is off until I switch it on.
- **Voices**: one profile per channel (starters for Raat Ki Kahani and Mishti Diaries): language, tone, audience, always / never, keywords. It goes into every writing prompt (drafts, agent team, post maker, repurpose, comment replies). Counts of approved, rejected and posted drafts; **Learn from results** reads them plus views and writes rules, winning hook patterns and things to avoid (each removable).
- **Hook lab**: 2–6 title + thumbnail-word variants for an idea, each a different angle. **Make thumbnail** draws one in the browser (YouTube 1280×720, Short 1080×1920 or square; horror / cosy / bold / clean styles; optional library picture) and saves it to the Library. Type CTR or views per variant (e.g. from YouTube's Test & compare); the best is suggested; the picked winner becomes a known hook of the voice.
- **Personal**: **My day** (today's and overdue tasks, habits, bills due this week, and content counts: drafts to review, scheduled, pastes waiting, new comments, new ideas). **Tasks** with date, time (= reminder), repeat (daily / weekly / monthly moves to the next date when ticked) and priority. **Habits** with 7-day ticks and streaks. **Notes** with search and pins. **Money & bills**: spend / income by category per month, monthly bills with reminders 2 days before, **Paid** logs the expense. The Today page shows a short My day card. The **Assistant** adds tasks, notes, bills, spending and habit ticks ("remind me to pay rent on the 5th").
- **Notifications**: the bell in the top bar lists what needs me: a reply to paste, a failed job or workflow, reminders, bills, brand comments, new trend ideas. Desktop pop-ups when allowed (Phone page). Phone push when \`ALLOW_PUSH=yes\` and turned on per device.
- **Phone**: install as an app (manifest, icon, service worker). With \`LAN_ACCESS=yes\` and \`npm run build\`, my phone on home Wi-Fi opens the laptop's address, types a 6-digit code shown on the laptop, and is paired (remove it any time). Unpaired devices, other networks and the internet get nothing. Phones need https to install and get push: make a certificate with mkcert (steps in \`.env.example\`).
- Safety: all of it is free; nothing posts without my approval and the Phase 5 lock; feeds are public and fetched on click; push and phone access are off until I switch them on; push carries only a short encrypted title. Tests run against a stand-in AI and fake feed, Facebook and push servers on 127.0.0.1, and the phone guard is checked without opening the laptop to the Wi-Fi.
- Sources: developers.google.com/youtube/v3/docs (commentThreads.list, comments.insert), developers.facebook.com/docs/graph-api (comments, Instagram comment replies), RFC 8030 / 8291 / 8292 (Web Push, message encryption, VAPID), web.dev (PWA install).
- Limits: not yet tried with real accounts (not going live yet). Google Trends' RSS address may change; update it with \`TRENDS_GOOGLE_BASE\`-style settings or a custom RSS source. YouTube replies need reconnecting YouTube once (new permission). Reminders and the daily trend fetch work only while the app is running; iPhone push works only after adding the app to the Home Screen.

## 9. Working routine`,
);
rep(
  "- Daily, 30 minutes: open **Today** (or ask the **Assistant**, check **Flow**)",
  "- Daily, 30 minutes: open **Today** (My day + content; or ask the **Assistant**, check **Flow**) → answer comments in **Inbox** → save a good **Trend** as an idea",
);
rep(
  "npm run check               (typecheck and formatting)",
  "npm run check               (typecheck and formatting)\nnpm run build               (optional: the app for your phone / running without Vite; then npm start)",
);
fs.writeFileSync(p, s);
console.log("brief updated");
