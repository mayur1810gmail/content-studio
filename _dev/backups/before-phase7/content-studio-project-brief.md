# Content Studio: Project Brief
Written 31 December 2026; updated 1 January 2027 after the clean-up pass and Phase 2. This summarises our whole discussion and what has been built. The project lives in `D:\laragon\www\content-studio-main`.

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
| Calendar | Schedule, streak, "today's 30 minutes" view | Yes: Calendar (month and week, drag to reschedule), Today page with streak; planner fills dates |
| Brands (CRM) | Leads, pitches, sample ads, payments | Yes: pipeline board, timeline, AI pitch + DM + sample ad from real numbers, sample ad → video, payments, follow-ups on Today |
| Analytics | Views, retention, follower growth, weekly lessons | Yes: numbers per post, follower history, what works by platform / tag / language / day, automatic insights, media kit |
| Weekly review | Wins, lessons, next week's actions | Yes: Review page (AI or copy-paste), optional weekly schedule; lessons feed scoring, research and scripts |
| Goals | Targets tied to real numbers | Yes: goals can track followers, views, posts per week, income or brands won |
| Budget | Spend and income against target | Basic: Money page (income / expense), net on Overview |

## 7. Architecture
- Front end: React, Vite, TypeScript (`client/`).
- Back end: Node, Express, TypeScript (`server/`), run with `tsx`. Listens on 127.0.0.1 only, so it is not reachable from the network.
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
- Keys stay in `.env`, never shared. `.env.example` lists every setting.

Tables: `ideas`, `drafts`, `versions`, `assets`, `channels`, `schedule`, `metrics`, `brands`, `transactions`, `goals`, `scripts`, `jobs`, `runs`, `steps`, `settings`, `renders`, `channel_stats` (follower history), `reviews`, `actions`, `ai_tasks` (one-off AI work: reviews, pitches), `brand_events`, `pitches`, `paid_usage`, `connections` (encrypted sign-ins per platform), `publications` (every publish attempt and its link), `ad_projects` (brief, tools, script, style guide, scenes, post kit), `ad_clips` (paid Kling requests); `drafts` has `assetId` (chosen video or image) and `url` (live post) (video jobs and their results; `assets` now has name, type, size and notes; `scripts` has scenes, voice and music) (plus `records_legacy`, the prototype's old data, kept just in case).

```
content-studio-main/
  client/src/   App (menu, #/page links, Ctrl+K), pages/ (Today, Ideas, Studio, Ad maker, Videos, Library, Calendar, Publish, Analytics, Review, Brands, …), components/, lib/api.ts
  server/       index.ts, db/ (migrations), providers/, agents/ (chain, roles, scoring, daily),
                jobs/ (queue, worker, scheduler), media/ (ffmpeg, voices, captions, render), publish/ (connections, platforms),
                assets.ts, analytics.ts, brands.ts, ads.ts + adMedia.ts (ad maker), settings.ts, routes/, cli/daily.ts
  shared/       types used by both sides; tools.ts (tool list and prompt formats)
  prompts/      researcher, scriptwriter, director, captions, planner, score, drafts (quick), review, pitch, ad-script, ad-plan, ad-scene
  data/         database, images, backups (private; not shared)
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

## 9. Working routine
- Daily, 30 minutes: open **Today** → approve drafts in **Publish** and press Post (or let approved posts go out at their time) → check **Calendar** → add ideas.
- Weekend, 2–3 hours: make images, record voice-overs, make videos (Videos page) and ads (Ad maker), pitch brands.
- Weekly (Sunday): press **Sync numbers** (Publish) and enter the rest (Analytics) → run the weekly review → tick off its actions during the week.

### How to run
```
cd D:\laragon\www\content-studio-main
copy .env.example .env      (first time only; leave AI_PROVIDER empty for free copy-paste)
npm run dev                 (opens the API and the app; use the address Vite prints)
npm run daily               (optional: daily drafts from the terminal)
npm run check               (typecheck and formatting)
winget install Gyan.FFmpeg  (once, free: needed to make videos)
```

## 10. Prompt for Claude (paste with this file)
> Read this brief. Build only the current phase, in small steps. Use the architecture above. After each step, tell me the commands to run and how to test it. Paid services may be built, but always locked behind an explicit `.env` opt-in with a confirmation per paid action; never call a real paid or plan-consuming service (real Claude CLI, Claude API, ElevenLabs, billed Google features) while building or testing: use stand-ins or local fake servers. No git on this project: no init, commits or pushes. Keep backups, tests and notes in the project's `_dev/` folder, not in AppData. Keep the app free by default, local-only and secure.
