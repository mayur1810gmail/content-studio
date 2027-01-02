# Content Studio: Features on Hold

What is **built but switched off** (and why), what **needs something from you** before it can work, and what is **not built**. Everything held is held on purpose: so nothing costs money, posts publicly, or opens the laptop to the network until you decide. How to switch each one on: [SETUP.md](SETUP.md).

Last updated: 1 January 2027 (after Phase 9).

## 1. Built, locked behind a `.env` switch

| Feature                                                  | Phase | Switch                                                 | Why it's held                        | Extra safety once on                                                 |
| -------------------------------------------------------- | ----- | ------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------- |
| Automatic AI with Claude Code CLI                        | 2     | `AI_PROVIDER=claude-code` + `ALLOW_PAID_AI=yes`        | uses a Claude plan's usage           | falls back to copy-paste when not allowed                            |
| Automatic AI with Claude API                             | 2     | `AI_PROVIDER=api` + `ALLOW_PAID_AI=yes` + credentials  | billed per token                     | same                                                                 |
| Automatic AI with OpenAI                                 | 6     | `AI_PROVIDER=openai` + `ALLOW_PAID_AI=yes` + key       | billed per token                     | same                                                                 |
| Gemini web search for the researcher                     | 2     | `GEMINI_WEB_SEARCH=yes`                                | can be billed                        | —                                                                    |
| ElevenLabs voice (Hindi)                                 | 4     | `ALLOW_PAID_MEDIA=yes` + key                           | paid                                 | confirm every click, `ELEVENLABS_MONTHLY_CHARS`, usage log           |
| Gemini images                                            | 4     | `ALLOW_PAID_MEDIA=yes` + key                           | may be billed                        | confirm, `IMAGE_MONTHLY_LIMIT`, log                                  |
| ChatGPT Images (OpenAI Images API, with Cast references) | 6, 7  | `ALLOW_PAID_MEDIA=yes` + key                           | paid                                 | confirm, shared image cap, log                                       |
| Kling image-to-video                                     | 6     | `ALLOW_PAID_MEDIA=yes` + key                           | paid per clip                        | confirm, `KLING_MONTHLY_CLIPS`, log                                  |
| Azure / Gemini / Sarvam text to speech                   | 7     | `ALLOW_PAID_MEDIA=yes` + key                           | paid beyond free tiers               | confirm, `TTS_MONTHLY_CHARS`, log                                    |
| Posting to YouTube, Instagram, Facebook, LinkedIn        | 5     | `ALLOW_PUBLISHING=yes`                                 | public; you chose not to go live yet | approved drafts only, once each, confirm, YouTube private by default |
| Posting approved drafts at their scheduled time          | 5     | `ALLOW_PUBLISHING=yes` + per-account switch in Publish | automatic public posting             | off per account until switched on                                    |
| Sending comment replies from the app                     | 8     | `ALLOW_PUBLISHING=yes`                                 | public                               | approve + confirm, never twice                                       |
| Phone access on home Wi-Fi                               | 8     | `LAN_ACCESS=yes` (+ `npm run build`)                   | opens a port on the home network     | private addresses only, pairing code, login                          |
| https for the phone                                      | 8     | `LAN_TLS_CERT`, `LAN_TLS_KEY` (mkcert)                 | needs a local certificate            | —                                                                    |
| Push notifications to phone / browser                    | 8     | `ALLOW_PUSH=yes` + per-device switch                   | uses browser push services           | short encrypted title only                                           |

## 2. Built, off until you switch it on in the app (free)

| Feature                                                      | Where                                |
| ------------------------------------------------------------ | ------------------------------------ |
| Daily drafts at a set time                                   | Automation                           |
| Weekly review on a schedule                                  | Review / Automation                  |
| Daily trend fetch                                            | Trends                               |
| Timed workflows (every day / week, when an idea is added)    | Workflows                            |
| Automatic backups (daily / weekly, encrypted, custom folder) | System                               |
| Start with Windows                                           | System, or `npm run bg:autostart-on` |
| 2-step sign-in                                               | Security                             |
| Desktop pop-up notifications                                 | Phone page                           |

## 3. Built, waiting for something from you

| Feature                         | What it needs                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------- |
| Login                           | create your account on first open (your running app already asks)                 |
| Stronger key protection         | `APP_SECRET` in `.env`, then reconnect accounts once                              |
| Connecting YouTube / LinkedIn   | your own developer app (client ID + secret in `.env`)                             |
| Connecting Facebook + Instagram | a Meta developer app + Page token                                                 |
| Growth from your real history   | CSV exports from YouTube Studio / Meta, or connected accounts → "Read my uploads" |
| Sync numbers, fetch comments    | connected accounts and posts published from the app                               |
| Real videos                     | your images / clips and voice-overs; ffmpeg installed                             |
| Free automatic AI               | a Gemini API key (free tier, billing off)                                         |
| First real runs                 | first week posted, first ad, first carousel, first workflow, first trend fetch    |

None of the real-account paths has been tried with real accounts yet (by design during development). They're tested against fake servers that copy the official APIs.

## 4. Not built (ideas for later)

| Idea                                                       | Why not (yet)                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Going live on the internet (hosting, domain)               | you asked to stay local; would need hosting costs and a bigger security review |
| Posting to X                                               | X has no free posting API; drafts open X with text filled in instead           |
| Spotify / podcast publishing                               | no suitable free API; stays manual                                             |
| LinkedIn comments in the inbox                             | LinkedIn's comments API needs special partner approval; paste works            |
| TikTok, Threads, Pinterest                                 | not in your channel list; could be added like the others                       |
| More than one login (family / team)                        | single owner by design; could add roles later                                  |
| Passkeys / Windows Hello sign-in                           | password + 2-step covers it for now                                            |
| Cloud backup upload (Drive / OneDrive API)                 | choose a synced folder instead: same result, no API keys                       |
| Reading YouTube Analytics API (retention, traffic sources) | needs an extra Google API + consent; Studio CSV export covers it for free      |
| Instagram Stories history                                  | the API only keeps stories for 24 hours                                        |
| Automatic thumbnail A/B testing on YouTube                 | YouTube's Test & compare is in Studio only; Hook lab records the results       |
| Bots that click around Instagram / LinkedIn                | against platform rules; risk of bans (decided in the brief)                    |
| Editing videos on a timeline                               | out of scope; scenes → MP4 + "Fine-tune in Videos" covers the common case      |
| Automatic music generation                                 | Suno / Udio via copy-and-paste prompts only                                    |

## 5. Known limits

- Timed work (reminders, workflows, backups, daily jobs) runs only while the app runs: use background mode + start with Windows.
- Character consistency in AI images is good, not perfect.
- YouTube uploads stay private until Google audits your API project.
- LinkedIn sign-ins expire after about 60 days; Meta tokens need extending.
- Lost backup password or lost password + recovery codes can't be recovered (`npm run reset-login` removes the login only).
- Google Trends' RSS address may change; add the new one as a custom source.
- iPhone push works only after adding the app to the Home Screen.
