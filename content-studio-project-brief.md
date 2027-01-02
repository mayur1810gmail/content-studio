# Content Studio: Project Brief
Written 31 December 2026; last updated 1 January 2027 after Phase 9 (login, backups, background running, growth from past posts, UI upgrade). This summarises our whole discussion and what has been built. The project lives in `D:\laragon\www\content-studio-main`.

**Other docs** (in `docs/`): [SETUP.md](docs/SETUP.md) (every setting, step by step), [QA-TESTING.md](docs/QA-TESTING.md) (how to test everything without spending), [FEATURES-ON-HOLD.md](docs/FEATURES-ON-HOLD.md) (what is built but switched off, and what is not built).

## 1. Goal
- Build an advanced local system that works like a content employee: researches, drafts, plans, tracks and learns. I review and post.
- Start posting in January 2027. Aim to earn within 6 months and move towards getting out of the rat trap by mid-2027.
- Not a basic project.

## 2. My situation
- IT job, limited time. Consistency and motivation are a challenge.
- Limited budget. On the Free plan now; will buy Pro later and continue.
- Windows, VS Code, Node 24, npm, Git Bash. Claude Code extension installed.
- Project folder: `D:\laragon\www\content-studio-main`. **No git on this project**: no init, commits or pushes.
- The Claude plan used for development is not mine. Development only: nothing may spend money, use up that plan, expose data or create security risks.
- Paid features (Claude API, ElevenLabs, AI images) **may be built**, but they stay locked until I switch them on in `.env`, so neither development nor my own testing can spend money by mistake.
- Backups, test files and notes stay inside the project folder (`_dev/`), never in AppData.

## 3. Content and channels
- Formats: animated and cartoon stories, horror, gaming clips, AI and tech, couple, pet cat, personal and food vlogs, trending topics, product-story ads.
- Languages: Hindi, English, Hinglish.
- Channels: YouTube and Instagram (several accounts), Facebook, LinkedIn (personal growth and AI), Spotify.
- Strategy: clips early for reach, original content as the core.
- Reference: an Instagram reel showing a "Content Engine" site (agent team, visual wall, per-platform previews). I want something similar, not a copy.

## 4. Honest conclusions
- A semi-automated system is achievable. A fully hands-off one is not a safe assumption.
- Replacing a salary by mid-2027 is very unlikely; side income is possible but not guaranteed.
- AI ad videos for small brands are the likeliest early income.
- Original content matters: reposted or mass-produced content gets limited reach or no monetisation. Clips need the creator's permission and real added value.
- Do not use bots that click around Instagram or LinkedIn.
- Start with horror stories and the cat. Add niches and accounts one at a time.
- Check my employment contract for side-income rules.

## 5. Budget (from January, once paid tools start)
| Item | Per month (approx.) |
|---|---|
| Claude Pro | ₹2,000–2,400 |
| ElevenLabs Starter (voice) | ₹660 with GST |
| Google AI Pro (images, video) | ₹1,950 |
| **Total** | **about ₹4,600–5,000** |

Six months: about ₹30,000, plus ₹10,000–12,000 buffer. Prices change, so check before buying. Check that any free tool tier allows commercial use.

Possible ad income if I land 2–4 ads a month at ₹3,000–10,000 each: ₹6,000–40,000. This is an assumption, and it can be ₹0.

**The app costs nothing to run by default.** It uses copy and paste (free) unless I choose another engine. Engines that cost money or use a Claude plan are locked behind a safety switch (see section 7).

## 6. Product vision
| Module | What it does | Built? |
|---|---|---|
| Idea inbox | Type or paste ideas; score and tag them | Yes: Ideas page, bulk paste, AI scoring and tags |
| Agent team | Researcher, scriptwriter, director, caption writer, planner, analyst | Yes: real chain, one step at a time (analyst = scoring) |
| Studio | Previews per platform, editing, versions, approve or reject | Yes: previews, edit, approve / reject / posted, history with restore |
| Asset library | Voice, images, clips, licences and sources | Yes: Library page (upload, licence, source, where each file is used, warnings for missing licences) |
| Video maker | Scenes, images, voice-over, music, captions → MP4 | Yes: Videos page, assembled locally with free ffmpeg (Phase 3) |
| Ad maker | One brief → script → scenes → image and video prompts per tool → approved images and clips → MP4 and post kit | Yes: Ad maker page (Phase 6); pick ChatGPT / Gemini / Midjourney… for images and Kling / Veo / Runway… for video |
| Assistant | Ask in my own words; it proposes actions I run with one click | Yes: Assistant page (Phase 7); never posts, approves or spends |
| Flow | One picture of all work: where it is, what needs me, what failed | Yes: Flow page (Phase 7) |
| Post maker | Topic → slides, captions per platform, hashtags, thread → finished slide images → drafts | Yes: Post maker page (Phase 7); carousels, single posts, stories, threads |
| Repurpose | One piece (transcript, draft, ad, post) → Short, Reel, LinkedIn, X thread, newsletter, podcast…; cut long videos into Shorts | Yes: Repurpose page with clip cutter (Phase 7) |
| Workflows | My own automations: trigger + steps (pick idea → team → post → repurpose → schedule) | Yes: Workflows page (Phase 7) |
| Cast | Consistent characters, pets and products: fixed description + reference pictures | Yes: Cast page (Phase 7), used by Ad maker and Post maker |
| Comments inbox | Comments from YouTube, Instagram, Facebook, LinkedIn in one place; AI replies in my voice, approved before sending; brand deals flagged | Yes: Inbox page (Phase 8); paste works offline, fetch for connected accounts |
| Trends radar | What's hot for horror and cats (Google Trends, Reddit, competitors' YouTube); good ones → Ideas | Yes: Trends page (Phase 8); free public feeds, on click or daily |
| Channel voices | Tone, words to use / avoid and winning hooks per channel; learns from approvals, rejections and views | Yes: Voices page (Phase 8), added to every writing prompt |
| Hook lab | Title + thumbnail variants, thumbnail maker, pick the winner by numbers | Yes: Hook lab page (Phase 8) |
| Personal manager | Tasks, reminders, habits, notes, bills and personal money, next to content work; the Assistant adds them too | Yes: Personal page (Phase 8) + My day on Today |
| Phone & alerts | Install as an app, use it from my phone on home Wi-Fi, notifications when something needs me | Yes: Phone page, bell (Phase 8); off until I switch it on |
| Calendar | Schedule, streak, "today's 30 minutes" view | Yes: Calendar (month and week, drag to reschedule), Today page with streak; planner fills dates |
| Brands (CRM) | Leads, pitches, sample ads, payments | Yes: pipeline board, timeline, AI pitch + DM + sample ad from real numbers, sample ad → video, payments, follow-ups on Today |
| Analytics | Views, retention, follower growth, weekly lessons | Yes: numbers per post, follower history, what works by platform / tag / language / day, automatic insights, media kit |
| Weekly review | Wins, lessons, next week's actions | Yes: Review page (AI or copy-paste), optional weekly schedule; lessons feed scoring, research and scripts |
| Goals | Targets tied to real numbers | Yes: goals can track followers, views, posts per week, income or brands won |
| Budget | Spend and income against target | Basic: Money page (income / expense with totals and net), net on Overview |
| Login | My account protects everything: password, optional 2-step code, auto-lock, signed-in devices | Yes: sign-in screen, Security page (Phase 9) |
| Account security | See how sign-ins and keys are stored without ever showing them; password asked again before risky changes | Yes: Security page (Phase 9) |
| Backups | One-click and automatic backups, optional encryption, restore from a file | Yes: System page, `npm run backup` (Phase 9) |
| Background running | Runs without a terminal, restarts if it crashes, optional start with Windows | Yes: `npm run bg:start`, System page (Phase 9) |
| Growth | Reads all my past posts (CSV or connected YouTube / Instagram), finds what grows, suggests the next posts | Yes: Growth page (Phase 9) |

## 7. Architecture
- Front end: React, Vite, TypeScript (`client/`).
- Back end: Node, Express, TypeScript (`server/`), run with `tsx`. Listens on 127.0.0.1 only, so it is not reachable from the network (Phase 8: optional home-Wi-Fi access for paired phones with `LAN_ACCESS=yes`). Requests with a foreign Host header are refused (stops DNS-rebinding web pages from reaching the local API).
- Data: SQLite via Node's built-in `node:sqlite` (`data/studio.db`); images, audio and finished videos in `data/assets`. Schema changes are versioned migrations; the database is backed up to `data/backups/` before each one.
- Jobs: a `jobs` table plus a local worker (one job at a time, retries with back-off, picks up jobs interrupted by a shutdown) and a local scheduler for daily drafts and the weekly review (both off by default). Both run only while the app is running.
- AI provider interface, so the engine can be swapped with `AI_PROVIDER` in `.env`:
  - `manual`: copy the request, paste the reply (works on Free). **Default.**
  - `gemini`: my own Google AI Studio key, free tier. Web search is off unless `GEMINI_WEB_SEARCH=yes`, because it can be billed.
  - `claude-code`: the Claude Code CLI on my own Pro plan.
  - `api`: Claude API, billed separately.
  - `openai`: OpenAI API, billed separately (Phase 6).
  - The engine can also be picked in the app (Automation → AI engine); each ad can use its own (its "Script & prompts" tool).
  - **Safety switch:** `claude-code`, `api` and `openai` only run if `.env` also says `ALLOW_PAID_AI=yes`. Otherwise the app falls back to copy and paste and shows a warning.
- Prompts are plain text files in `prompts/`; edit them without restarting.
- Media (Phase 3, all free and local): ffmpeg makes the MP4 (1080×1920, 30 fps, H.264 + AAC) with a slow zoom per image and burned-in captions; Windows' built-in offline voices read English scripts; my own recording (in the browser) or uploaded audio covers Hindi. Tools are started without a shell, so no text can run as a command.
- Paid media (Phase 4, **off by default**): ElevenLabs voice (reads Hindi) and Gemini image generation. Three locks: `ALLOW_PAID_MEDIA=yes` plus a key in `.env`; a "this costs money" confirmation on every click (the server refuses without it); optional monthly caps (`ELEVENLABS_MONTHLY_CHARS`, `IMAGE_MONTHLY_LIMIT`). Every paid call is logged and shown on the Automation page.
- Publishing (Phase 5, **locked by default**): official APIs only (YouTube Data API resumable upload, Instagram Reels resumable upload, Facebook Page posts, LinkedIn Posts API). X has no free posting API, so X drafts open X with the text filled in. Sign-ins (OAuth with PKCE for Google and LinkedIn, a pasted Page token for Meta) are **encrypted (AES-256-GCM)** in the database and never sent to the browser. Code in `server/publish/`.
- Ad maker (Phase 6): `shared/tools.ts` lists the tools for text, images, video, voice and music and writes each scene's prompt in that tool's style from one structured shot (subject, action, setting, camera, lighting, mood, motion, things to avoid), so switching tools needs no AI call. Each AI step is an `ai_task` (copy-paste or automatic). Optional paid in-app generators: ChatGPT Images (OpenAI Images API) and Kling image-to-video (API key, polled in the background); same locks as Phase 4 plus `KLING_MONTHLY_CLIPS`. The final MP4 reuses the Phase 3 renderer, which now also takes video clips and 16:9 / 1:1 sizes. Code in `server/ads.ts`, `server/adMedia.ts`.
- Phase 7: **assistant** (`server/assistant.ts`, prompt `chat.md`): a chat message becomes an `ai_task`; the reply is text plus proposed actions from a fixed list (add idea, agent team, drafts, ad, post, repurpose, schedule, run workflow, score, open page). Actions run only when clicked. **Workflows** (`server/workflows.ts`): trigger (manual, daily, weekly, when an idea is added) + up to 12 steps, run by the job worker one step at a time; a step that needs the AI waits and the run carries on when the task or agent run finishes. No step publishes, approves or spends. **Flow** (`server/flow.ts`) counts work per stage. **Post maker** (`server/posts.ts`, prompt `post-plan.md`) draws the text on slides with ffmpeg + libass (free). **Repurpose** (`server/repurpose.ts`, prompt `repurpose.md`) and the clip cutter (ffmpeg crop to 9:16 with sound). **Cast** (`server/cast.ts`): the description fills the style guide; in-app ChatGPT Images send the reference pictures through the OpenAI image edits endpoint. **Text to speech**: Azure AI Speech, Gemini speech and Sarvam AI, locked like Phase 4 with one `TTS_MONTHLY_CHARS` cap.
- Phase 8: **inbox** (`server/inbox.ts`, prompt `replies.md`): pasted or fetched comments (YouTube commentThreads, Instagram and Facebook comments, read-only, on click); reply suggestions are an `ai_task`; sending uses comments.insert / Graph replies only with `ALLOW_PUBLISHING=yes` + a confirm. **Trends** (`server/trends.ts`, prompt `trend-brief.md`): a tiny RSS/Atom reader (no packages), https only, private and loopback addresses refused (also after redirects), 2 MB cap, generic User-Agent. **Voices** (`server/voices.ts`, prompts `voice-learn.md`, `hooks.md`): the voice block is added as `{{voice}}` to drafts, scriptwriter, captions, planner, post-plan, repurpose and replies prompts; ideas get a voice by keywords. **Personal** (`server/personal.ts`). **Notifications** (`server/notifications.ts`): checked every minute, each thing once. **Web Push** (`server/push.ts`): VAPID + aes128gcm with node:crypto only, keys made locally, only to browser push services, off unless `ALLOW_PUSH=yes`. **Phone access** (`server/lan.ts`): private addresses + a pairing code (6 digits, 5 minutes, one use, rate-limited) → HttpOnly SameSite=Strict cookie; pairing is laptop-only; optional https with an mkcert certificate. PWA: `client/public` (manifest, service worker that never caches API data, icons made by `_dev/tools/make-icons.mjs`); `npm run build` puts the app in `dist/client`, which the server serves.
- Phase 9: **login** (`server/auth.ts`): one owner account; passwords hashed with scrypt (N=2^15); session token = 32 random bytes, only its SHA-256 stored; cookie `cs_session` is HttpOnly + SameSite=Strict (+ Secure over https); 12 h idle / 30 days with "keep me signed in" / 90 days at most; every `/api` call needs it (except sign-in, the phone pairing claim and OAuth callbacks). Sign-up only while no account exists and only from the laptop itself. Wrong passwords: 5 per 15 minutes per address, plus a 1-minute pause for everyone after 20. Writes from another origin are refused. **Re-auth**: connecting / disconnecting accounts, pairing phones, backups, restore, 2-step and password changes ask for the password again (valid 10 minutes). **2-step sign-in**: TOTP (RFC 6238, own code, any authenticator app), replay-protected, 8 one-time recovery codes. **Auto-lock** after idle minutes (per browser). **Security log** (kept 365 days). **Backups** (`server/backup.ts`, `server/lib/zip.ts`): a .zip (database snapshot via VACUUM INTO + library files + manifest) or an encrypted .csbk (AES-256-GCM, key from the password with scrypt; also carries the sign-in key so it restores on another computer). Restore previews first, makes a safety backup, copies the database in with SQLite's backup API, swaps the library and keeps my current login. Automatic daily / weekly backups keep the newest N. **Background** (`server/cli/background.ts`, `supervisor.ts`): a small supervisor restarts the server if it crashes; logs in `data/logs/server.log` (rotated at 5 MB); start with Windows = a `.vbs` in my Startup folder (no admin, nothing installed). **Growth** (`server/growth.ts`, prompt `next-content.md`): `past_posts` from CSV (YouTube Studio / Meta Business Suite / Instagram exports, columns matched by name) or read-only APIs (YouTube uploads playlist + video statistics; Instagram /media + insights), up to 1,000 per import; free maths (medians, lift by format / topic / language / hook / length / title style / weekday / hour / platform, monthly timeline, trend, winning words, tips); "Suggest next posts" is one `ai_task` whose ideas land in Ideas with source "growth".
- Keys stay in `.env`, never shared. `.env.example` lists every setting. The app never sends key values to the browser; the Security page only says "set" or "not set".

Tables: `ideas`, `drafts`, `versions`, `assets`, `channels`, `schedule`, `metrics`, `brands`, `transactions`, `goals`, `scripts`, `jobs`, `runs`, `steps`, `settings`, `renders`, `channel_stats` (follower history), `reviews`, `actions`, `ai_tasks` (one-off AI work: reviews, pitches), `brand_events`, `pitches`, `paid_usage`, `connections` (encrypted sign-ins per platform), `publications` (every publish attempt and its link), `ad_projects` (brief, tools, script, style guide, scenes, post kit), `ad_clips` (paid Kling requests), `characters` (cast), `post_projects`, `repurposes`, `workflows`, `workflow_runs`, `chat_messages`, `comments`, `trend_sources`, `trends`, `trend_briefs`, `voices`, `hook_tests`, `tasks`, `habits`, `habit_logs`, `notes`, `bills`, `expenses`, `notifications`, `push_subscriptions`, `devices` (Phase 8), `users`, `sessions`, `security_log`, `past_posts`, `growth_reports` (Phase 9); `ideas` has `voiceId` and `source`; `ad_projects` has `characterId`; `drafts` has `assetId` (chosen video or image) and `url` (live post) (video jobs and their results; `assets` now has name, type, size and notes; `scripts` has scenes, voice and music) (plus `records_legacy`, the prototype's old data, kept just in case).

```
content-studio-main/
  client/src/   App (menu, #/page links, Ctrl+K), pages/ (Today, Personal, Inbox, Assistant, Flow, Ideas, Studio, Post maker, Ad maker, Repurpose, Videos, Cast, Library, Calendar, Publish, Analytics, Review, Brands, Trends, Voices, Hook lab, Workflows, Phone, Growth, Security, System, …), components/ (Bell, AuthGate, UserMenu…), lib/ (api.ts, auth.ts)
  server/       index.ts, db/ (migrations), providers/, agents/ (chain, roles, scoring, daily),
                jobs/ (queue, worker, scheduler), media/ (ffmpeg, voices, captions, render), publish/ (connections, platforms),
                assets.ts, analytics.ts, brands.ts, ads.ts + adMedia.ts (ad maker), posts.ts, repurpose.ts, cast.ts, workflows.ts, assistant.ts, flow.ts, slots.ts (Phase 7), inbox.ts, trends.ts, voices.ts, personal.ts, notifications.ts, push.ts, lan.ts (Phase 8), auth.ts, backup.ts, system.ts, autostart.ts, growth.ts, lib/zip.ts (Phase 9), settings.ts, routes/, cli/ (daily, background, supervisor, backup, reset-login)
  client/public/ manifest, service worker, icons (installable app)
  shared/       types used by both sides; tools.ts (tool list and prompt formats)
  prompts/      researcher, scriptwriter, director, captions, planner, score, drafts (quick), review, pitch, ad-script, ad-plan, ad-scene, post-plan, repurpose, chat, replies, trend-brief, voice-learn, hooks, next-content
  data/         database, images, backups, logs (private; not shared)
  docs/         SETUP, QA-TESTING, FEATURES-ON-HOLD
  _original-prototype/   the first prototype, for reference only
  _dev/         backups before each phase, tests (stand-in AI, fake paid services), screenshots
```

## 8. Phases
| Phase | Plan | Deliverable | Done when | Status |
|---|---|---|---|---|
| 0 (now) | Free | Skeleton, database, idea inbox, manual provider | One idea becomes saved drafts | **Done** |
| 1 (early Jan) | Free | Platform previews, approval, calendar, copy buttons | First week is posted | **Built**: my part is posting the first week |
| 2 | Pro | Claude Code provider, agent roles, research | Daily drafts with one command | **Built and tested with a stand-in AI**; needs a real run on my own plan or Gemini key |
| 3 | Pro + tools | Voice, image and video adapters, asset library | A video is assembled from one idea | **Built and tested** (test images, test tone, Windows voice; English and Hindi captions). Needs a real video with my own images |
| 4 | Pro | Analytics, weekly review, brand CRM | Decisions come from data | **Built and tested with a stand-in AI and fake paid services**. Needs real numbers from my first posts |
| 5 | Pro | Official publishing APIs, scheduling, new UI | Approved posts publish reliably | **Built and tested against fake platform servers**; new responsive UI. Needs my own developer apps and a first real (private) upload |
| 6 | Pro + tools | Ad maker: step-by-step ad video from one brief, selectable text / image / video / voice / music tools | An ad goes from idea to MP4 and post kit in one flow | **Built and tested with a stand-in AI and fake OpenAI / Kling servers**. Needs a first real ad made with ChatGPT Images + Kling |
| 7 | Pro + tools | Assistant, flow view, custom workflows, social post maker, reuse and repurpose, consistent characters, text to speech | Say what I want, click, and the work moves on by itself up to my approval | **Built and tested with a stand-in AI and fake OpenAI / speech servers**. Needs a first real carousel and a first real workflow run |
| 8 | Pro (free by default) | Comments inbox, trends radar, channel voices + thumbnail maker + hook tests, personal manager, phone app + notifications | Comments answered in my voice, ideas come from trends, my day in one place, the phone tells me when I'm needed | **Built and tested with a stand-in AI and fake feed / Facebook / push servers**. Not live yet (my choice): needs real comments, a first trend fetch, and phone access switched on at home |
| 9 | Free | Login + 2-step, account security, backup and restore, background running, growth from past posts, docs, UI upgrade | My data is locked, backed up and survives a crash; the app tells me what to post next from my own history | **Built and tested** (145 checks, fake YouTube / Instagram servers, real backup → restore round trip, real background start / crash / restart). Needs my own account created, a first backup, and my first CSV exports |

### What Phase 2 does
- **Agent team** (Studio → "Run agent team", or Ideas → "Run team"): Researcher → Scriptwriter → Director → Caption writer → Planner. Each step is a background job with its own prompt file.
  - Researcher: angle, hooks, audience, trends, facts with sources, risks. Searches the web only when the engine allows it.
  - Scriptwriter: the original 45–60 second script in the idea's language.
  - Director: 5–10 scenes with visual prompts; saved as a video script (opens in Videos with per-scene prompts).
  - Caption writer: all 11 platform drafts from the script. Approved or posted drafts are never overwritten; old text goes into history.
  - Planner: dates and times over the next 14 days, at most 2 posts a day.
- **Copy-paste mode** (free): each step waits in Studio with "Copy request"; I paste the reply and the chain continues.
- **Analyst**: scores unscored ideas 0–100 with tags and a reason, using past views when there are any.
- **Daily drafts**: scores new ideas, then runs the team on the best unused ones (1–10 a day). Three ways to start it:
  - `npm run daily` in a terminal
  - "Run daily drafts now" on the Automation page
  - automatically at a set time (off by default; runs while the app is open, or at the next start that day)
- **Today page**: streak, what to post now (copy and mark posted), drafts to review, runs that need me.

### What Phase 3 does
- **Library** page: upload images, audio and video; set licence and source; see which video uses each file. Files in use can't be deleted. A video made from an unlicensed file shows a warning.
- **Videos** page, one scene at a time:
  1. Open a script (the director's, a YouTube Short draft, or pasted text: blank line between scenes).
  2. Per scene: edit narration and visual prompt, "Copy image prompt", make the image in any tool, upload it (or pick one from the library). Reorder, add or remove scenes.
  3. Voice-over: record my own voice in the browser, pick audio from the library, or use a Windows voice (English only unless a Hindi voice is installed in Windows → Speech).
  4. Optional music from the library (volume slider). Use only music I'm allowed to use.
  5. "Make video (MP4)": runs in the background, usually under a minute. Play, download, or download captions as .srt.
- Scene lengths follow the voice-over; without one, each scene uses its seconds (or reading speed). A scene without an image gets a dark background.
- Needs ffmpeg once: `winget install Gyan.FFmpeg` (free). Nothing leaves the laptop.

### What Phase 4 does
- **Analytics** page: enter views, likes, comments, shares, saves and retention per post (entering some keeps the rest), and today's followers per account. Shows the period against the one before, what works by platform / tag / language / weekday, top and weakest posts, goals and brand deals. **Automatic insights** need no AI (e.g. "Hinglish averages 6× English. Do more Hinglish"). **Media kit**: real numbers to copy into pitches.
- **Review** page (weekly): the last 7 days of numbers, the insights, goals and last week's actions go to the analyst (AI or copy-paste). It returns a summary, wins, problems, lessons, keep / change / stop, up to 5 actions and up to 3 new ideas (one click to add). **Lessons are fed into idea scoring, the researcher and the scriptwriter**, so the next content follows the data. Actions show on Today. Optional weekly schedule (off by default; in copy-paste mode it just waits).
- **Brands** page (CRM): pipeline board by stage with totals; per brand a timeline (calls, emails, notes), **AI pitch** (email + DM + sample ad, using only the media kit's real numbers), pitch status (sent → replied → won / lost moves the brand along), **sample ad → video script** in one click, payments (also recorded in Money). Due follow-ups show on Today.
- **Goals** can track a number: total followers, views (30 days), posts in 7 days, income this month, brands won. Progress shows in Analytics.
- **Paid voice and images** (Videos page) appear only after `ALLOW_PAID_MEDIA=yes`: "AI voice (paid)" and "Generate image (paid)" per scene, each asking first.
- Fixed in Phase 4: saving voice-overs and videos failed when the temp folder and the project were on different drives (C: vs D:).

### What Phase 5 does
- **Publish** page: connect accounts, then a queue in three tabs (To approve, Ready to post, Published).
  - YouTube and LinkedIn: "Connect" opens their own sign-in page. Facebook + Instagram: paste the Page ID, Instagram account ID and a Page token; the app checks them first.
  - Per post: date and time, which video or image to post (default: the idea's latest rendered video), character count, what is missing ("Needs a video", "Connect YouTube first"), **Post now** (asks first; YouTube asks private / unlisted / public), status while uploading, the error with "Try again", and a link to the live post.
  - X drafts: **Open in X** with the text filled in, then "I posted it".
  - **Sync numbers**: reads views, likes, comments (and Instagram saves / shares) for posts published from here into Analytics. Free and read-only; also runs once a day by itself.
- **Locks**: nothing is posted unless `ALLOW_PUBLISHING=yes`; only approved drafts; a draft is never posted twice; one attempt per click (no silent retries); posting at the scheduled time is off per account until I switch it on; YouTube uploads default to private (Google forces private until the API project is audited).
- **New UI** (ideas taken from the best schedulers):
  - Grouped menu (Create / Plan & post / Grow / Manage) that can be collapsed; on a phone, a bottom tab bar (Today, Studio, Calendar, Publish, More) and a slide-in menu.
  - Every page has its own link (`#/publish`), so back, refresh and bookmarks work.
  - **Ctrl+K** (or /) search: jump to any page or run an action.
  - Light and dark theme; compact spacing; messages appear as small pop-ups that hide themselves.
  - **Calendar**: month and week grid, **drag a post onto a day** to reschedule, a "Not scheduled" tray, and a star on my best weekday. On a phone it becomes an agenda list (Later-style visual planner).
  - **Best time to post** heatmap in Analytics: average views by weekday and time posted, from my own numbers (Metricool-style).
  - **Character counters** on every draft with each platform's limit (X 280 per post, LinkedIn 3,000, Instagram 2,200 and 30 hashtags, YouTube description 5,000), Typefully-style.
  - Approve-then-publish queue (Planable / Buffer-style) and a **Get set up** checklist on Today.
- Sources used: later.com/blog/best-social-media-schedulers, metricool.com/best-social-media-scheduling-tools, buffer.com/resources/buffer-vs-metricool; API docs: developers.google.com/youtube/v3/docs/videos/insert, developers.google.com/youtube/data/guides/quota_and_compliance_audits, developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads, learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api.
- Limits: not yet tried with real accounts. Meta may need app review for accounts other than my own (my own work in development mode). LinkedIn sign-ins expire after about 60 days. Spotify episodes stay manual.

### What Phase 6 does
- **Ad maker** page (Create menu): fill one form: product, idea, offer, audience, call to action, length (15/30/45/60 s), format (9:16, 16:9, 1:1), style, language (English, Hindi, Hinglish), tone.
- Steps, each with **approve / edit / rework with a note**:
  1. **Script**: hook → problem → product → proof → call to action, timed to the length, plus a **style guide** (look, colours, a fixed description of the character and the product that is repeated in every prompt so scenes stay consistent).
  2. **Scenes & images**: the approved script is split into scenes; each has its voice-over, on-screen text and a shot. The image prompt is shown **in the format of the image tool I picked**, with Copy and Open buttons. Upload the image back, then Approve or Reject; "Rework" asks the AI to rewrite just that shot.
  3. **Clips**: the video prompt for each scene in the format of the video tool I picked (Kling: prompt, negative prompt, image-to-video, 5 or 10 s). Upload the clip back and approve it. Free option: no AI video, the approved image gets a slow zoom.
  4. **Voice & video**: voice-over with the free Windows voice, my own recording, ElevenLabs (paid) or any copy-paste tool; music from the library or a Suno / Udio prompt; then the MP4 is made on this computer (clips or images, captions, voice, music). "Fine-tune in Videos" opens it in the Videos page.
  5. **Post kit**: captions per platform, hashtags, 3 ad-copy variants, a thumbnail prompt.
  - A scene progress strip, and **Prompt pack** downloads (.md and .json) with every prompt for the chosen tools.
- **Tools I can pick** (per ad, defaults in Automation → My tools). Switching only rewrites the prompts: no AI call, no cost.
  - Script & prompts: ChatGPT, Gemini, Claude.ai, DeepSeek, Copilot (copy and paste), or automatic: Gemini API (free key), OpenAI API, Claude API, Claude Code (paid, locked).
  - Images: **ChatGPT Images** (default), Gemini (Nano Banana), Midjourney, Leonardo, Ideogram, Flux, Adobe Firefly, JSON.
  - Video: **Kling** (default), Google Veo (Flow), Runway, Sora, Hailuo (MiniMax), Pika, Luma Dream Machine, JSON, or free image + zoom.
  - Voice: Windows (free), my own recording, ElevenLabs, Google AI Studio speech, CapCut. Music: my library, Suno, Udio, YouTube Audio Library, none.
- **In-app generation (paid, off by default)**: ChatGPT Images through the OpenAI Images API, Gemini images, and Kling image-to-video. Locks: `ALLOW_PAID_MEDIA=yes` plus the key, a "this costs money" confirmation every time, monthly caps (`IMAGE_MONTHLY_LIMIT`, `KLING_MONTHLY_CLIPS`), every call logged. Without them everything still works by copy and paste.
- Copy-paste cost: about 2 pastes per ad (script, scene plan) plus one per rework. With a free Gemini key the AI steps run by themselves.
- Sources: kling.ai/document-api (authentication with an API key, image-to-video, query task), developers.openai.com/api/reference/resources/images/methods/generate and the image-generation guide.
- Limits: AI video inside the app needs paid Kling credits; other video tools are copy and paste. Character consistency across AI images is good but not perfect; the fixed character description helps, and a reference image in the tool helps more. OpenAI's image model names change: set `OPENAI_IMAGE_MODEL` to a current one. OpenAI's speech models are being retired, so OpenAI voice is not offered. Not yet tried with real OpenAI or Kling accounts.

### What Phase 7 does
- **Assistant** (top of the menu): type what I want in English, Hindi or Hinglish ("make a carousel about my cat and put it on the calendar"). It knows my ideas, drafts, calendar, ads, posts, workflows and numbers, answers, and proposes actions as buttons: **Do it**, **Skip**, or **Do all**. Nothing runs before I click; it can't post, approve or spend money. Each done action has an **Open** button to the page.
- **Flow**: three lanes (ideas → agent team → drafts → approved → scheduled → posted; the makers; automation) with counts, "needs you" and "failed" marks, and a list of everything that needs attention. Click any box to go there.
- **Workflows**: my own automations. Trigger: when I click Run, every day at a time, every week on a day, or when I add an idea. Steps (up to 12): add an idea, pick the best idea, write drafts, run the agent team, make an ad plan (optionally approve the script and plan scenes), make a social post, repurpose, schedule the drafts (free days, at most 2 a day, my best hour), leave a note. 4 templates. Each run has a log; a run waits where the AI needs a paste and carries on by itself afterwards. **Workflows never approve, post or spend**: approving stays my job.
- **Post maker**: topic, type (carousel, single post, story, text thread), slides, language, size (4:5, 1:1, 9:16), platforms, tone, call to action, optional cast member. The AI plans a cover, one idea per slide and a call-to-action slide, captions per platform, hashtags, a thread version and alt text. Per slide: edit text, copy the picture prompt for my image app, upload, or make it in the app (paid, locked). **Make finished slides** draws the text on each picture on this computer (free). **Send to drafts** makes one draft per platform with the cover attached. Rework with a note.
- **Repurpose**: start from pasted text or a transcript, a draft, a post, an ad or a video script. Make a YouTube Short script, Reel, LinkedIn post, X thread, carousel, newsletter, Facebook post or podcast script, in the same language or English / Hindi / Hinglish. Every piece becomes a draft. With timestamps the AI suggests Short-sized moments, and the **clip cutter** cuts parts of a library video into 9:16 (or 1:1, 4:5, 16:9) clips with sound (free, ffmpeg).
- **Cast (consistent characters)**: save a character, pet or product once with a fixed description and up to 8 reference pictures (plus an optional https link for tools that want an image URL). Pick it in the Ad maker or Post maker: the description is written into every prompt and wins over the AI's own wording, and in-app ChatGPT Images send the reference pictures. A **character-sheet prompt** (front, side, back, expressions) makes the first reference, and tips explain how to use references in ChatGPT, Gemini, Midjourney, Leonardo, Ideogram, Flux, Firefly, Kling, Veo, Runway and others.
- **Text to speech**: an "AI voice service" box in Ad maker → Voice & video and in Videos: **Azure AI Speech** (Hindi and Indian-English neural voices; free tier 0.5M characters a month), **Gemini speech** (with a "how to say it" style line), **Sarvam AI** (Indian voices). Long scripts are split and joined into one MP3 on this computer. Locks: `ALLOW_PAID_MEDIA=yes` plus the key, a confirmation every time, `TTS_MONTHLY_CHARS`, every call logged. More voice apps (ElevenLabs, Murf, PlayHT, WellSaid, Speechify, Narakeet, CapCut…) are in the tool list for copy and paste.
- Safety: everything new is free by default and works by copy and paste; paid parts stay locked. The test suite runs only against a stand-in AI and fake servers on 127.0.0.1.
- Sources: learn.microsoft.com (Azure Speech REST text to speech), ai.google.dev (Gemini speech generation), docs.sarvam.ai (text to speech), developers.openai.com (image edits with reference images).
- Limits: not yet tried with real speech or image accounts. Character consistency with references is much better but still not perfect in every tool. Timed workflows run only while the app is running. The assistant needs one paste per message in copy-paste mode (none with a free Gemini key).

### What Phase 8 does
- **Inbox**: every comment in one list, brand deals first. Paste comments from any app (`Name: comment`, one per line; works offline), or **Fetch comments** on posts the app published (read-only, on click, connected accounts only; LinkedIn is paste-only because its comments API needs special approval). A free first pass flags brand deals, questions and spam. **Suggest replies** asks the AI once for all new comments, in the channel's voice and the commenter's language, and marks brand / question / praise / negative / spam. I edit, **Approve**, then **Copy** + **Mark sent**, or **Send** from the app (only with `ALLOW_PUBLISHING=yes` and a confirm; never twice). **Add to Brands** makes a lead with the comment on its timeline.
- **Trends**: a starter set (Google Trends India, r/nosleep, r/Thetruthishere, r/cats) or my own sources: subreddits, competitors' YouTube channels, any https RSS. Each item gets a score (fits my niches + fresh + reach) and a niche (horror / cats / each voice's keywords, English and Hindi words). **Only my niches** hides the rest. **+ Idea** saves one to the Ideas inbox with the right voice. **Competitors** shows each channel's best videos of the month by views per day, with outliers marked. **Ideas from trends** asks the AI for fresh angles; they land in Ideas. Daily fetch is off until I switch it on.
- **Voices**: one profile per channel (starters for Raat Ki Kahani and Mishti Diaries): language, tone, audience, always / never, keywords. It goes into every writing prompt (drafts, agent team, post maker, repurpose, comment replies). Counts of approved, rejected and posted drafts; **Learn from results** reads them plus views and writes rules, winning hook patterns and things to avoid (each removable).
- **Hook lab**: 2–6 title + thumbnail-word variants for an idea, each a different angle. **Make thumbnail** draws one in the browser (YouTube 1280×720, Short 1080×1920 or square; horror / cosy / bold / clean styles; optional library picture) and saves it to the Library. Type CTR or views per variant (e.g. from YouTube's Test & compare); the best is suggested; the picked winner becomes a known hook of the voice.
- **Personal**: **My day** (today's and overdue tasks, habits, bills due this week, and content counts: drafts to review, scheduled, pastes waiting, new comments, new ideas). **Tasks** with date, time (= reminder), repeat (daily / weekly / monthly moves to the next date when ticked) and priority. **Habits** with 7-day ticks and streaks. **Notes** with search and pins. **Money & bills**: spend / income by category per month, monthly bills with reminders 2 days before, **Paid** logs the expense. The Today page shows a short My day card. The **Assistant** adds tasks, notes, bills, spending and habit ticks ("remind me to pay rent on the 5th").
- **Notifications**: the bell in the top bar lists what needs me: a reply to paste, a failed job or workflow, reminders, bills, brand comments, new trend ideas. Desktop pop-ups when allowed (Phone page). Phone push when `ALLOW_PUSH=yes` and turned on per device.
- **Phone**: install as an app (manifest, icon, service worker). With `LAN_ACCESS=yes` and `npm run build`, my phone on home Wi-Fi opens the laptop's address, types a 6-digit code shown on the laptop, and is paired (remove it any time). Unpaired devices, other networks and the internet get nothing. Phones need https to install and get push: make a certificate with mkcert (steps in `.env.example`).
- Safety: all of it is free; nothing posts without my approval and the Phase 5 lock; feeds are public and fetched on click; push and phone access are off until I switch them on; push carries only a short encrypted title. Tests run against a stand-in AI and fake feed, Facebook and push servers on 127.0.0.1, and the phone guard is checked without opening the laptop to the Wi-Fi.
- Sources: developers.google.com/youtube/v3/docs (commentThreads.list, comments.insert), developers.facebook.com/docs/graph-api (comments, Instagram comment replies), RFC 8030 / 8291 / 8292 (Web Push, message encryption, VAPID), web.dev (PWA install).
- Limits: not yet tried with real accounts (not going live yet). Google Trends' RSS address may change; if it stops working, add the new address as a custom RSS source. YouTube replies need reconnecting YouTube once (new permission). Reminders and the daily trend fetch work only while the app is running; iPhone push works only after adding the app to the Home Screen.

### What Phase 9 does
- **Login**: the first visit asks me to create my account (username + password of 10+ characters, strength meter, show / hide). After that the app opens on a sign-in screen; "Keep me signed in" lasts 30 days. Top-right menu: Lock now, Security, Sign out.
- **Auto-lock**: after 30 minutes away (choose 5, 15, 30, 60 or 120 minutes, or never; per browser) the app locks; the password unlocks it without losing the page.
- **2-step sign-in** (Security page): add the setup key (shown with a Copy button) to Google Authenticator, Microsoft Authenticator, 2FAS or any TOTP app, type a code, save the 8 recovery codes. Free and offline.
- **Password asked again** before anything risky: connecting or removing accounts, changing the Meta token, pairing or removing phones, making or downloading backups, restoring, changing the password or 2-step. Good for 10 minutes.
- **Security page**: a security check (score + what to fix), connected accounts shown as "encrypted" with no token anywhere on the screen, which `.env` keys are set (never their values), the safety switches (paid AI, paid media, publishing, push, phone access), signed-in devices (sign out one or all others), and an activity log (sign-ins, failures, lock, accounts connected / removed, backups, restores).
- **Forgot the password**: `npm run reset-login` in the project folder (type RESET). Content stays; the next visit asks for a new account.
- **Backups** (System page): **Back up now** (optionally with a password → encrypted .csbk), a list with Download (one-time link) and Delete, **Restore from a file** (or from the list): it shows what's inside first (date, posts, ideas, files), then asks to type RESTORE; a safety backup of the current state is made first. **Automatic backups**: off / daily / weekly after an hour I choose, keep the newest 1–60, optional folder (e.g. a OneDrive / Google Drive synced folder or another drive), optional encryption with a saved (encrypted) password. `npm run backup` does the same from the terminal.
- **Background running**: `npm run bg:start` builds the app once and runs it with no terminal open at http://127.0.0.1:3001 (the `PORT`); it restarts by itself if it crashes. `bg:status`, `bg:logs`, `bg:restart`, `bg:stop`. **Start with Windows**: a switch on the System page (or `bg:autostart-on`). The System page also shows the mode, storage used and recent log lines.
- **Growth page**: bring in past posts and learn from them.
  - **CSV** (works now, no account): drop the export from YouTube Studio (Analytics → Advanced mode → Content → Export → CSV), Meta Business Suite (Insights → Content → Export) or Instagram (Professional dashboard → export), or paste the rows. Columns are matched by name; totals rows and duplicates are skipped.
  - **Connected accounts**: "Read my YouTube uploads" / "Read my Instagram posts" read **all previous posts** (up to 1,000 per click) with views, likes, comments (Instagram: reach, saves, shares when insights are allowed). Read-only; nothing is posted or changed.
  - The analysis (free, on this laptop): posts analysed, usual views, last 3 months against the 3 before, posts per week, views over time, **what works for you** (format, topic, language, hook, length, title style, weekday, hour, platform, each against my usual), winning words, best and weakest posts, and plain tips ("Hinglish gets 1.2× your usual views").
  - **Suggest next posts**: the numbers go to the AI engine once (copy and paste by default) and 3, 6, 9 or 12 ideas come back with a hook, format, channel and why; **Open them in Ideas**.
- **UI upgrade**: foldable menu groups (remembered; the open page's group always shows) with a new Settings group (Security, System, Phone); two-column layouts that don't leave gaps; labels aligned in forms; Money, Accounts and Goals got an add / edit card with required marks, examples, sensible defaults (today, expense, active), totals (income, spent, net; followers; goals done), search, and an empty state; tables highlight on hover, numbers right-aligned; mobile tables for Growth stay compact. Ideas from SaaS dashboard patterns (grouped collapsible sidebars, settings grouped by what they affect, clear accordion headers).
- Safety: everything is free; backups, logs and the key file stay on this laptop unless I pick another folder; nothing in Phase 9 posts or spends. Tests run against fake YouTube and Instagram servers on 127.0.0.1.
- Sources: saasframe.io (dashboard design 2026, sidebar navigation, settings navigation), saasui.design (sidebar and accordion patterns), ui.aceternity.com (grouped sidebar); RFC 6238 (TOTP); developers.google.com/youtube/v3 (playlistItems, videos.list); developers.facebook.com (Instagram media and insights).
- Limits: one account (no family / team logins). Forgetting both the password and recovery codes means `npm run reset-login`. A lost backup password can't be recovered. Background mode and automatic backups work while the laptop is on. Instagram insights need the insights permission on the Meta token; without it posts still import with likes and comments.

## 9. Working routine
- Daily, 30 minutes: open **Today** (My day + content; or ask the **Assistant**, check **Flow**) → answer comments in **Inbox** → save a good **Trend** as an idea → approve drafts in **Publish** and press Post (or let approved posts go out at their time) → check **Calendar** → add ideas.
- Weekend, 2–3 hours: make images, record voice-overs, make videos (Videos page) and ads (Ad maker), pitch brands.
- Weekly (Sunday): press **Sync numbers** (Publish) and enter the rest (Analytics) → run the weekly review → tick off its actions during the week.
- Monthly: import fresh CSV exports (or Read my uploads) on **Growth** → **Suggest next posts** → check the Security page's check list → download a backup to another drive.

### How to run
```
cd D:\laragon\www\content-studio-main
copy .env.example .env      (first time only; leave AI_PROVIDER empty for free copy-paste)
npm run dev                 (opens the API and the app; use the address Vite prints)
npm run daily               (optional: daily drafts from the terminal)
npm run check               (typecheck and formatting)
npm run build               (optional: the app for your phone / running without Vite; then npm start)
npm run bg:start            (run in the background, no terminal; bg:stop / bg:status / bg:logs)
npm run bg:autostart-on     (start with Windows)
npm run backup              (make a backup now)
npm run reset-login         (forgot the password: removes the login, keeps content)
winget install Gyan.FFmpeg  (once, free: needed to make videos)
```

## 10. Prompt for Claude (paste with this file)
> Read this brief. Build only the current phase, in small steps. Use the architecture above. After each step, tell me the commands to run and how to test it. Paid services may be built, but always locked behind an explicit `.env` opt-in with a confirmation per paid action; never call a real paid or plan-consuming service (real Claude CLI, Claude API, ElevenLabs, billed Google features) while building or testing: use stand-ins or local fake servers. No git on this project: no init, commits or pushes. Keep backups, tests and notes in the project's `_dev/` folder, not in AppData. Keep the app free by default, local-only and secure. Every /api route sits behind the login; risky actions call requireRecent (password again).
