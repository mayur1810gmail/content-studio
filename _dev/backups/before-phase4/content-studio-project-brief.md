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
| Calendar | Schedule, streak, "today's 30 minutes" view | Yes: Calendar (14 days), Today page with streak; planner fills dates |
| Brands (CRM) | Leads, pitches, sample ads, payments | Basic: brands table (stage, value, follow-up); pitches and samples in Phase 4 |
| Analytics | Views, retention, follower growth, weekly lessons | Basic: views entered by hand; weekly review in Phase 4 |
| Budget | Spend and income against target | Basic: Money page (income / expense), net on Overview |

## 7. Architecture
- Front end: React, Vite, TypeScript (`client/`).
- Back end: Node, Express, TypeScript (`server/`), run with `tsx`. Listens on 127.0.0.1 only, so it is not reachable from the network.
- Data: SQLite via Node's built-in `node:sqlite` (`data/studio.db`); images, audio and finished videos in `data/assets`. Schema changes are versioned migrations; the database is backed up to `data/backups/` before each one.
- Jobs: a `jobs` table plus a local worker (one job at a time, retries with back-off, picks up jobs interrupted by a shutdown) and a local scheduler for daily drafts. Both run only while the app is running.
- AI provider interface, so the engine can be swapped with `AI_PROVIDER` in `.env`:
  - `manual`: copy the request, paste the reply (works on Free). **Default.**
  - `gemini`: my own Google AI Studio key, free tier. Web search is off unless `GEMINI_WEB_SEARCH=yes`, because it can be billed.
  - `claude-code`: the Claude Code CLI on my own Pro plan.
  - `api`: Claude API, billed separately.
  - **Safety switch:** `claude-code` and `api` only run if `.env` also says `ALLOW_PAID_AI=yes`. Otherwise the app falls back to copy and paste and shows a warning.
- Prompts are plain text files in `prompts/`; edit them without restarting.
- Media (Phase 3, all free and local): ffmpeg makes the MP4 (1080×1920, 30 fps, H.264 + AAC) with a slow zoom per image and burned-in captions; Windows' built-in offline voices read English scripts; my own recording (in the browser) or uploaded audio covers Hindi. Tools are started without a shell, so no text can run as a command.
- Not built, on purpose: paid voice or image generation (e.g. ElevenLabs, paid Google or OpenAI image models). Images are made in any tool I choose, using the copied prompt, then uploaded. Add a paid adapter only after asking.
- Later adapters: publishing. Check each platform's current API rules before building auto-upload.
- Keys stay in `.env`, never shared. `.env.example` lists every setting.

Tables: `ideas`, `drafts`, `versions`, `assets`, `channels`, `schedule`, `metrics`, `brands`, `transactions`, `goals`, `scripts`, `jobs`, `runs`, `steps`, `settings`, `renders` (video jobs and their results; `assets` now has name, type, size and notes; `scripts` has scenes, voice and music) (plus `records_legacy`, the prototype's old data, kept just in case).

```
content-studio-main/
  client/src/   App, pages/ (Today, Ideas, Studio, Videos, Library, …), components/, lib/api.ts
  server/       index.ts, db/ (migrations), providers/, agents/ (chain, roles, scoring, daily),
                jobs/ (queue, worker, scheduler), media/ (ffmpeg, voices, captions, render),
                assets.ts, routes/, cli/daily.ts
  shared/       types used by both sides
  prompts/      researcher, scriptwriter, director, captions, planner, score, drafts (quick)
  data/         database, images, backups (private; not shared)
  _original-prototype/   the first prototype, for reference only
```

## 8. Phases
| Phase | Plan | Deliverable | Done when | Status |
|---|---|---|---|---|
| 0 (now) | Free | Skeleton, database, idea inbox, manual provider | One idea becomes saved drafts | **Done** |
| 1 (early Jan) | Free | Platform previews, approval, calendar, copy buttons | First week is posted | **Built**: my part is posting the first week |
| 2 | Pro | Claude Code provider, agent roles, research | Daily drafts with one command | **Built and tested with a stand-in AI**; needs a real run on my own plan or Gemini key |
| 3 | Pro + tools | Voice, image and video adapters, asset library | A video is assembled from one idea | **Built and tested** (test images, test tone, Windows voice; English and Hindi captions). Needs a real video with my own images |
| 4 | Pro | Analytics, weekly review, brand CRM | Decisions come from data | Not started (basic views, brands and money pages exist) |
| 5 | Later | Official publishing APIs, scheduling | Approved posts publish reliably | Not started |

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

## 9. Working routine
- Daily, 30 minutes: open **Today** → post what's due → review new drafts in Studio → add ideas.
- Weekend, 2–3 hours: make images, record voice-overs, make videos (Videos page), pitch brands.
- Weekly: review numbers; keep, change or stop.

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
> Read this brief. Build only the current phase, in small steps. Use the architecture above. After each step, tell me the commands to run and how to test it. Don't add paid services without asking. No git on this project: no init, commits or pushes. Don't call any paid or plan-consuming AI (real Claude CLI, Claude API, billed Google features) while building or testing; use a stand-in. Keep the app free by default, local-only and secure.
