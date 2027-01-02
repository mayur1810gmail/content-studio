# Content Studio: Setup Guide (every feature, every setting)

This guide takes you from nothing to every feature working. **Everything is free by default.** Anything that could cost money, post publicly, or open the laptop to the network is **off** until you switch it on in `.env`. Skip any section you don't need.

Project folder: `D:\laragon\www\content-studio-main`. Run every command below from this folder, in a terminal (PowerShell, Git Bash or the VS Code terminal).

Contents

1. [What you need once](#1-what-you-need-once)
2. [First start and your account](#2-first-start-and-your-account)
3. [The `.env` file](#3-the-env-file)
4. [Security: make it safer in 5 minutes](#4-security-make-it-safer-in-5-minutes)
5. [AI engine (copy-paste, Gemini, Claude, OpenAI)](#5-ai-engine)
6. [Making videos (ffmpeg, voices, captions)](#6-making-videos)
7. [Paid images, video and voice (locked)](#7-paid-images-video-and-voice-locked)
8. [Connecting accounts and publishing (locked)](#8-connecting-accounts-and-publishing-locked)
9. [Growth: bring in your past posts](#9-growth-bring-in-your-past-posts)
10. [Background running and start with Windows](#10-background-running-and-start-with-windows)
11. [Backups and restore](#11-backups-and-restore)
12. [Phone access, install as an app, notifications](#12-phone-access-install-as-an-app-notifications)
13. [Timed jobs (daily drafts, weekly review, trends, workflows)](#13-timed-jobs)
14. [Moving to a new computer](#14-moving-to-a-new-computer)
15. [Troubleshooting](#15-troubleshooting)
16. [Every command](#16-every-command)

---

## 1. What you need once

| What                | Why                              | How                                                                                      |
| ------------------- | -------------------------------- | ---------------------------------------------------------------------------------------- |
| Node.js 24 or newer | runs the app                     | nodejs.org, or `winget install OpenJS.NodeJS.LTS`. Check with `node -v`                  |
| The packages        | libraries the app uses           | `npm install` (once, and again after an update that changes `package.json`)              |
| ffmpeg (optional)   | making MP4 videos, slides, clips | `winget install Gyan.FFmpeg`, then open a **new** terminal. Check with `ffmpeg -version` |
| mkcert (optional)   | https for your phone             | see [section 12](#12-phone-access-install-as-an-app-notifications)                       |

No database server, no Docker, no accounts. The database is a single file in `data/`.

## 2. First start and your account

1. Copy the settings file (first time only):
   ```
   copy .env.example .env
   ```
   (Git Bash: `cp .env.example .env`.) Leave it as it is to start; everything works for free.
2. Start the app:
   ```
   npm run dev
   ```
   Open the address Vite prints (usually http://localhost:5173).
3. **Create your account.** The first visit shows "Create your account":
   - Username: anything (e.g. your first name). Not an email is needed.
   - Password: at least 10 characters, not a common password, not containing the username. The bar shows strength; a long phrase of 4 random words is ideal.
   - This screen only appears while no account exists, and only on this laptop. After that, everyone (including you) sees the sign-in screen.
4. **Keep me signed in** on the sign-in screen = 30 days on this browser. Without it, 12 hours of inactivity signs you out.
5. Top-right round button (your initial): **Lock now**, **Security**, **Sign out**.

**Forgot your password?** Stop nothing; run in the project folder:

```
npm run reset-login
```

Type `RESET`. Only the login is removed (your content, accounts and settings stay). Open the app and create the account again.

## 3. The `.env` file

- `.env` holds your keys and safety switches. It is private: never send, upload or screenshot it.
- `.env.example` lists every setting with a comment; copy a line from there into `.env` and fill it in.
- After changing `.env`, restart the app (`Ctrl+C` then `npm run dev`, or `npm run bg:restart` in background mode).
- The Security page shows which keys are set (never their values) and the state of every safety switch.

Safety switches (all **off** by default):

| Switch                 | What it unlocks                                                                         | Leave off unless…                                    |
| ---------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `ALLOW_PAID_AI=yes`    | Claude Code CLI, Claude API, OpenAI as the AI engine                                    | the plan or account is yours and you accept the cost |
| `ALLOW_PAID_MEDIA=yes` | in-app ElevenLabs / Azure / Gemini / Sarvam voices, Gemini / OpenAI images, Kling video | you have your own keys and set monthly caps          |
| `ALLOW_PUBLISHING=yes` | posting to YouTube, Instagram, Facebook, LinkedIn, and sending comment replies          | you're ready to go live                              |
| `ALLOW_PUSH=yes`       | phone / browser push notifications                                                      | you want alerts on your phone                        |
| `LAN_ACCESS=yes`       | opening the app from paired phones on home Wi-Fi                                        | you want phone access at home                        |

## 4. Security: make it safer in 5 minutes

Open **Security** in the menu (Settings group). The **Security check** lists what to fix. Recommended:

1. **Turn on 2-step sign-in** (Security → 2-step sign-in → Set up):
   1. Install any authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…).
   2. In the app choose "Enter a setup key", name it `Content Studio`, paste or type the key shown, type "time-based".
   3. Type the 6-digit code it shows → **Turn on**.
   4. **Save the 8 recovery codes** somewhere safe (password manager or paper). Each works once if you lose your phone.
2. **Set `APP_SECRET`** in `.env` (the key that encrypts your saved sign-ins). Without it the key sits in `data/.secret`, next to the database, so a copy of `data/` contains both.
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
   Put the output after `APP_SECRET=`, restart, then **reconnect your accounts once** on the Publish page (old sign-ins were sealed with the old key). Keep a copy of this value in your password manager.
3. **Auto-lock** (Security → Password → Auto-lock): 5, 15, 30 (default), 60, 120 minutes or never. Per browser.
4. **Automatic encrypted backups** ([section 11](#11-backups-and-restore)).
5. Check **Signed-in devices** now and then; "Sign out other devices" ends every session except this one.

What the app asks your password for again (valid for 10 minutes): connecting, disconnecting or changing accounts, the Meta token, pairing or removing phones, making, downloading or restoring backups, changing the password, 2-step on / off.

Too many wrong passwords: after 5 in 15 minutes from one address, that address waits; after 20 in total, everyone waits 1 minute. Every sign-in, failure, lock and sensitive change is in **Security → Activity**.

## 5. AI engine

Pick in the app: **Automation → AI engine** (wins over `.env`). Per ad, the "Script & prompts" tool can differ.

| Engine                                 | Cost                  | Setup                                                                                                                                                                           |
| -------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Copy and paste** (`manual`, default) | free                  | nothing. Each AI step shows **Copy request**: paste it into ChatGPT / Gemini / Claude.ai, copy the reply back, **Paste reply**                                                  |
| **Gemini** (`gemini`)                  | free tier             | aistudio.google.com → Get API key → `GEMINI_API_KEY=…`. Keep billing **off** on that Google project to stay free. `GEMINI_WEB_SEARCH=no` keeps search (which can be billed) off |
| Claude Code (`claude-code`)            | uses your Claude plan | install the Claude Code CLI signed in to **your** plan; `ALLOW_PAID_AI=yes`; `CLAUDE_BIN` if `claude` isn't on PATH                                                             |
| Claude API (`api`)                     | billed per token      | `ant auth login` (or `ANTHROPIC_API_KEY=`), `ALLOW_PAID_AI=yes`. Default model `claude-opus-5-6`, effort `medium`                                                               |
| OpenAI (`openai`)                      | billed per token      | `OPENAI_API_KEY=`, `ALLOW_PAID_AI=yes`, set a current `OPENAI_MODEL`                                                                                                            |

If a paid engine is picked but `ALLOW_PAID_AI` isn't `yes`, the app falls back to copy and paste and shows a warning. Prompts live in `prompts/*.md`; edit them any time (no restart).

## 6. Making videos

1. Install ffmpeg (section 1). Optional: `FFMPEG_BIN` / `FFPROBE_BIN` with full paths if not on PATH.
2. Voices, free: Windows' built-in voices (Settings → Time & language → Speech → add voices; Hindi voices if offered), your own recording in the browser, or uploaded audio.
3. Captions use Nirmala UI (covers Hindi). Other font: `CAPTION_FONT_FILE` (path to .ttf) and `CAPTION_FONT_NAME`.
4. Videos page → open a script → per scene upload an image → voice-over → **Make video (MP4)**.

## 7. Paid images, video and voice (locked)

All need `ALLOW_PAID_MEDIA=yes` **plus** the service key, then ask "this costs money" on every click. Set monthly caps first:

| Service                 | Keys                                                                         | Cap                            |
| ----------------------- | ---------------------------------------------------------------------------- | ------------------------------ |
| ElevenLabs voice        | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`                                  | `ELEVENLABS_MONTHLY_CHARS`     |
| Gemini images           | `GEMINI_API_KEY` (billing may apply)                                         | `IMAGE_MONTHLY_LIMIT`          |
| ChatGPT Images (OpenAI) | `OPENAI_API_KEY`, current `OPENAI_IMAGE_MODEL`                               | `IMAGE_MONTHLY_LIMIT` (shared) |
| Kling image-to-video    | `KLING_API_KEY` (app.klingai.com → developer → API keys)                     | `KLING_MONTHLY_CLIPS`          |
| Azure AI Speech         | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` (free F0 tier: 0.5M chars / month) | `TTS_MONTHLY_CHARS` (shared)   |
| Gemini speech           | `GEMINI_API_KEY`, `GEMINI_TTS_MODEL`                                         | `TTS_MONTHLY_CHARS`            |
| Sarvam AI               | `SARVAM_API_KEY`                                                             | `TTS_MONTHLY_CHARS`            |

Every paid call is listed on the Automation page. Without these, everything still works by copy and paste with the tools you pick in the Ad maker.

## 8. Connecting accounts and publishing (locked)

Connecting an account is safe: it only stores an encrypted sign-in. **Posting** needs `ALLOW_PUBLISHING=yes`, an approved draft and a confirm each time. Posting at the scheduled time is off per account until you switch it on in Publish.

**YouTube**

1. console.cloud.google.com → new project → APIs & Services → Library → enable **YouTube Data API v3**.
2. OAuth consent screen → External → add yourself as a test user.
3. Credentials → Create → OAuth client ID → **Web application** → Authorised redirect URI:
   `http://127.0.0.1:3001/api/connect/youtube/callback` (change 3001 if you changed `PORT`).
4. `.env`: `GOOGLE_CLIENT_ID=…`, `GOOGLE_CLIENT_SECRET=…`, restart.
5. Publish → YouTube → **Connect** (password asked) → Google's page → allow. Uploads stay private until Google audits the API project.

**LinkedIn**

1. linkedin.com/developers → Create app → Products: "Sign In with LinkedIn using OpenID Connect" + "Share on LinkedIn".
2. Auth → redirect URL `http://127.0.0.1:3001/api/connect/linkedin/callback`.
3. `.env`: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`. Sign-ins last about 60 days → **Reconnect**.

**Facebook Page + Instagram** (business or creator account linked to the Page)

1. developers.facebook.com → Create app (Business) → add Facebook Login, Instagram Graph API.
2. Graph API Explorer → your app → permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights` (the last one lets Growth read reach / saves / shares) → generate a **Page** access token (extend it to long-lived).
3. Publish → Facebook + Instagram: paste Page ID, Instagram account ID and the token (password asked). The app checks them first.

**X**: no free posting API; drafts open X with text filled in. **Spotify**: manual.

## 9. Growth: bring in your past posts

**Growth** page (Grow group). More posts = better advice.

CSV (works now, no account needed):

- **YouTube Studio**: Analytics → **Advanced mode** → Content tab → choose a long period (e.g. Lifetime) → Export (top right) → **Comma-separated values (.csv)** → open the zip, use `Table data.csv`. Pick platform YouTube, drop the file.
- **Meta Business Suite** (Facebook + Instagram): Insights → Content → choose dates → Export data → CSV.
- **Instagram app**: Professional dashboard → Insights / Content you shared → export if offered; otherwise use Meta Business Suite.
- Or paste the rows ("…or paste the rows"). Columns are matched by name (title, views, likes, comments, shares, saves, reach, published date, duration, average % viewed, subscribers…). Total rows and posts already imported are skipped; re-importing updates numbers.

Connected accounts (after section 8, no `ALLOW_PUBLISHING` needed; read-only):

- **Read my YouTube uploads**: all your channel's uploads (up to 1,000 per click) with views, likes, comments and duration.
- **Read my Instagram posts**: all posts with likes and comments; with the insights permission also views, reach, saves and shares.

Then: pick a platform tab (All, YouTube, Instagram…), read **What to post next**, choose how many ideas, **Suggest next posts** (one AI request; copy-paste in free mode), **Open them in Ideas**. Remove a wrong post from "All imported posts" (its Remove button).

## 10. Background running and start with Windows

Runs the app with no terminal open; restarts it if it crashes.

1. Stop `npm run dev` first (`Ctrl+C`): both use the same port.
2. `npm run bg:start` (builds the app the first time, ~10 s).
3. Open **http://127.0.0.1:3001** (or your `PORT`). Install it as an app from the browser's address bar (Edge / Chrome "Install") for a desktop icon.
4. `npm run bg:status` (running? since when?), `npm run bg:logs` (last lines of `data/logs/server.log`), `npm run bg:restart`, `npm run bg:stop`.
5. **Start with Windows**: System page → switch on, or `npm run bg:autostart-on`. It puts `Content Studio.vbs` in your Startup folder (`shell:startup`); no admin, nothing installed. `bg:autostart-off` removes it.
6. After updating the code: `npm run bg:restart` (rebuilds the app).

To go back to development: `npm run bg:stop`, then `npm run dev`.

## 11. Backups and restore

**System** page → Backups.

- **Back up now**: type a password (8+ characters) to encrypt (file `.csbk`), or leave empty (file `.zip`). Contains the database, every library file and, when encrypted, the sign-in key so it restores fully on another computer. **A lost backup password can't be recovered.**
- Saved backups: **Download** (one-time link), **Restore**, **Delete**.
- **Automatic backups**: How often (off / daily / weekly), After this hour, Keep the newest (1–60; hand-made backups are never deleted), Folder (optional full path, e.g. `D:\Backups\ContentStudio` or a OneDrive / Google Drive synced folder; not inside the library folder `data\assets`), Backup password + "Encrypt backups with this password" (the password is stored encrypted). **Save**. Automatic backups run while the app is on; a failure shows in the bell.
- Terminal: `npm run backup` (uses the saved settings).

**Restore**: System → **Restore from a file** (or Restore on a listed backup) → password if encrypted → the preview shows date, counts of ideas / drafts / posts / files → type `RESTORE` → confirm. A safety backup of the current state is made first. Your current login is kept. Accounts that can't be decrypted (a `.zip` from another computer) show "reconnect".

Good habit: once a month download a backup to another drive or cloud folder.

## 12. Phone access, install as an app, notifications

1. `.env`: `LAN_ACCESS=yes`. Run `npm run build` once (or use background mode, which builds).
2. Restart. Windows may ask to allow Node: allow **Private networks** only.
3. Phone page on the laptop → **Pair a phone** (password asked) → a 6-digit code (5 minutes, one use).
4. On the phone (same Wi-Fi) open `http://<laptop Wi-Fi address>:3001` (shown on the Phone page), type the code. Then sign in with your account.
5. **https** (needed to install on phones and for push):
   ```
   winget install FiloSottile.mkcert
   mkcert -install
   mkcert -cert-file data/lan-cert.pem -key-file data/lan-key.pem 192.168.1.20 localhost
   ```
   (use your laptop's address). `.env`: `LAN_TLS_CERT=data/lan-cert.pem`, `LAN_TLS_KEY=data/lan-key.pem`. Install mkcert's root certificate on the phone (`mkcert -CAROOT` shows where it is).
6. **Push**: `ALLOW_PUSH=yes`, `PUSH_CONTACT=mailto:content-studio@localhost` (don't use your personal email), restart, then Phone page → turn on notifications per device. iPhone: add to Home Screen first.
7. `LAN_HOSTNAMES=mylaptop.local` if you open it by name.

## 13. Timed jobs

All off by default; they run only while the app is running (background mode keeps it running).

| Job                           | Where to switch on                                           |
| ----------------------------- | ------------------------------------------------------------ |
| Daily drafts                  | Automation → schedule (or `npm run daily`)                   |
| Weekly review                 | Review page / Automation                                     |
| Daily trend fetch             | Trends page                                                  |
| Timed workflows               | Workflows → trigger "every day / week" (`WORKFLOW_CHECK_MS`) |
| Reminders, bills              | always on (`NOTIFY_CHECK_MS`)                                |
| Automatic backups             | System page (`BACKUP_CHECK_MS`)                              |
| Posting at the scheduled time | Publish → per account (needs `ALLOW_PUBLISHING=yes`)         |

## 14. Moving to a new computer

1. Old computer: System → Back up now **with a password** → download the `.csbk`.
2. New computer: copy the project folder **without** `data/` and `node_modules/`; `npm install`; copy your `.env` (securely).
3. `npm run dev`, create an account, System → Restore from a file → the `.csbk` → password → `RESTORE`.
4. If you use `APP_SECRET`, put the same value in the new `.env` before restoring.

## 15. Troubleshooting

| Problem                               | Fix                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| "Port 3001 is busy" on `bg:start`     | `npm run dev` is running: stop it, or `npm run bg:status`                                              |
| Sign-in says "Too many tries"         | wait the minutes shown; check Security → Activity for unknown addresses                                |
| Lost phone with the authenticator     | use a recovery code; then Security → 2-step → turn off and set up again                                |
| Lost password and recovery codes      | `npm run reset-login`                                                                                  |
| "Reconnect" on an account             | sign-in key changed (new `APP_SECRET` or restored zip): Publish → Reconnect                            |
| Restore refuses the file              | wrong password, a file from a newer app version, or not a Content Studio backup                        |
| Growth import shows 0 added           | wrong platform picked, or no recognisable title / views columns: open the CSV and check the header row |
| Instagram import has no reach / saves | the token lacks `instagram_manage_insights`; posts still import                                        |
| Videos fail                           | `ffmpeg -version` in a new terminal; set `FFMPEG_BIN`                                                  |
| Phone can't open the app              | same Wi-Fi? `LAN_ACCESS=yes`? Windows firewall allowed on Private? paired?                             |
| Something else                        | `npm run bg:logs` (background) or the `npm run dev` terminal output                                    |

## 16. Every command

```
npm install               install packages (once / after updates)
npm run dev               develop: API + app with live reload (http://localhost:5173)
npm run build             build the app into dist/client (phone / npm start)
npm start                 run the built app without Vite (http://127.0.0.1:3001)
npm run bg:start          run in the background (restarts on crash)
npm run bg:stop           stop the background app
npm run bg:restart        rebuild and restart it
npm run bg:status         is it running?
npm run bg:logs           recent log lines
npm run bg:autostart-on   start with Windows
npm run bg:autostart-off  don't start with Windows
npm run backup            make a backup now
npm run reset-login       remove the login (keeps content)
npm run daily             daily drafts once
npm run check             typecheck + formatting check
```
