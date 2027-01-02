# Content Studio: Project Brief
Written 31 December 2026. This summarises our whole discussion. Keep it in `D:\Projects\content-studio`.

## 1. Goal
- Build an advanced local system that works like a content employee: researches, drafts, plans, tracks and learns. I review and post.
- Start posting in January 2027. Aim to earn within 6 months and move towards getting out of the rat trap by mid-2027.
- Not a basic project.

## 2. My situation
- IT job, limited time. Consistency and motivation are a challenge.
- Limited budget. On the Free plan now; will buy Pro later and continue.
- Windows, VS Code, Node, npm, Git Bash (Git logged in). Claude Code extension installed.
- Folder `D:\Projects\content-studio` exists, with `package.json` and `package-lock.json` from an empty `npm install`.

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

## 6. Product vision
| Module | What it does |
|---|---|
| Idea inbox | Type or paste ideas; score and tag them |
| Agent team | Researcher, scriptwriter, director, caption writer, planner, analyst |
| Studio | Previews per platform, editing, versions, approve or reject |
| Asset library | Voice, images, clips, licences and sources |
| Calendar | Schedule, streak, "today's 30 minutes" view |
| Brands (CRM) | Leads, pitches, sample ads, payments |
| Analytics | Views, retention, follower growth, weekly lessons |
| Budget | Spend and income against target |

## 7. Architecture
- Front end: React, Vite, TypeScript.
- Back end: Node, Express, TypeScript.
- Data: SQLite; media in `/data/assets`.
- Jobs: a queue table and local scheduler (runs only while the laptop is on).
- AI provider interface, so the engine can be swapped:
  - `manual`: copy request, paste reply (works on Free)
  - `claude-code`: uses the Pro plan
  - `api`: Claude API, billed separately
- Later adapters: voice, image, video, publishing. Check each platform's current API rules before building auto-upload.
- Keys stay in `.env`, never in Git.

Tables: `ideas`, `drafts`, `versions`, `assets`, `channels`, `schedule`, `metrics`, `brands`, `transactions`, `jobs`.

```
content-studio/
  client/   server/   shared/   data/   prompts/
```

## 8. Phases
| Phase | Plan | Deliverable | Done when |
|---|---|---|---|
| 0 (now) | Free | Skeleton, database, idea inbox, manual provider | One idea becomes saved drafts |
| 1 (early Jan) | Free | Platform previews, approval, calendar, copy buttons | First week is posted |
| 2 | Pro | Claude Code provider, agent roles, research | Daily drafts with one command |
| 3 | Pro + tools | Voice, image and video adapters, asset library | A video is assembled from one idea |
| 4 | Pro | Analytics, weekly review, brand CRM | Decisions come from data |
| 5 | Later | Official publishing APIs, scheduling | Approved posts publish reliably |

## 9. Working routine
- Daily, 30 minutes: review, approve, post.
- Weekend, 2–3 hours: film, produce, pitch brands.
- Weekly: review numbers; keep, change or stop.

## 10. Prompt for Claude (paste with this file)
> Read this brief. Build only the current phase, in small steps. Use the architecture above. After each step, tell me the commands to run and how to test it. Don't add paid services without asking.
