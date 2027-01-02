# Content Studio: How to Test and QA Everything

The golden rule: **testing must never spend money, use up a Claude plan, post anything public, or touch a real account.** Everything below is built so that this holds:

- The automatic test scripts start their **own** copy of the server on a spare port (3091–3132), with their **own** database in `_dev/tests/<phase>/`. Your real `data/` is never touched.
- Every outside service (Claude CLI, Gemini, OpenAI, ElevenLabs, Kling, Azure / Sarvam speech, YouTube, Instagram, Facebook, LinkedIn, RSS feeds, push services) is replaced by a **fake server on 127.0.0.1** that answers like the real one. Fake keys only.
- For your own manual QA in the real app, keep `.env` as shipped: `ALLOW_PAID_AI=no`, `ALLOW_PAID_MEDIA=no`, `ALLOW_PUBLISHING=no`, `ALLOW_PUSH=` empty, AI engine = copy and paste. With those, no button can spend or post.

Contents

1. [Before you start](#1-before-you-start)
2. [Automatic checks (one command each)](#2-automatic-checks)
3. [Manual QA checklist, page by page](#3-manual-qa-checklist)
4. [Security QA (login, locks, secrets)](#4-security-qa)
5. [Backup and restore QA](#5-backup-and-restore-qa)
6. [Background mode QA](#6-background-mode-qa)
7. [Growth QA](#7-growth-qa)
8. [Phone, mobile and UI QA](#8-phone-mobile-and-ui-qa)
9. [Going-live rehearsal (when you decide to)](#9-going-live-rehearsal)
10. [Reporting a problem](#10-reporting-a-problem)

---

## 1. Before you start

- `npm install` done; ffmpeg installed for video tests (`ffmpeg -version`).
- **Make a backup first** (System → Back up now) before manual testing on your real data, so you can go back.
- Use a test channel name / test ideas (e.g. "TEST – haunted well") so they're easy to delete after.
- Keep the terminal running `npm run dev` visible: errors show there.

## 2. Automatic checks

Run from the project folder. Each prints `✓` / `✗` lines and a summary like `145 passed, 0 failed`. They don't need `npm run dev` running and don't disturb it (different ports).

| Command                               | What it checks                                                                                                                                                                                                            | Fakes used                            | Time   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------ |
| `npm run check`                       | TypeScript types + formatting of every file                                                                                                                                                                               | none                                  | ~20 s  |
| `node _dev/tests/p4/test.mjs`         | ideas, agent chain, scoring, drafts, analytics, review, brands, goals (**run first**: later scripts copy its data)                                                                                                        | fake Claude CLI                       | ~1 min |
| `node _dev/tests/p4/paid-test.mjs`    | paid voice / image adapters: locks, confirm, caps, logging                                                                                                                                                                | fake ElevenLabs + Gemini              | ~20 s  |
| `node _dev/tests/p4/render-check.mjs` | MP4 rendering (captions, zoom, audio)                                                                                                                                                                                     | none (ffmpeg)                         | ~30 s  |
| `node _dev/tests/p5/test.mjs`         | connecting accounts, encryption, publishing locks, upload flows, number sync                                                                                                                                              | fake Google / YouTube, Meta, LinkedIn | ~1 min |
| `node _dev/tests/p6/test.mjs`         | ad maker, tool picker, OpenAI text / images, Kling clips                                                                                                                                                                  | fake OpenAI + Kling                   | ~1 min |
| `node _dev/tests/p7/test.mjs`         | cast, post maker, repurpose + clip cutter, workflows, assistant, flow, text to speech                                                                                                                                     | fake OpenAI + speech                  | ~2 min |
| `node _dev/tests/p8/test.mjs`         | inbox, trends, voices, hook lab, personal, notifications, web push, phone guard                                                                                                                                           | fake feeds, Facebook, push            | ~1 min |
| `npx tsx _dev/tests/p8/lan-unit.ts`   | phone pairing guard without opening Wi-Fi                                                                                                                                                                                 | none                                  | ~5 s   |
| `node _dev/tests/p9/test.mjs`         | login, 2-step, rate limits, re-auth, lock, security overview, backups (plain + encrypted), live restore, background runner + crash restart + autostart, growth CSV + YouTube / Instagram import + analysis + next-content | fake YouTube + Instagram              | ~2 min |
| `node _dev/tests/p9/shots.mjs`        | screenshots of every page (desktop 1400 px + phone 390 px, dark + light) and the sign-in screens, plus console errors                                                                                                     | none (headless Edge)                  | ~2 min |

Screenshots land in `_dev/tests/p9/shots/` (`d-*.png` desktop, `m-*.png` phone). Open a few after any UI change.

How logging in works in tests: `_dev/tests/auth-shim.mjs` is loaded first by every test. When the test server answers "sign in first", it creates a throwaway account (`tester`) in the **test** database and retries. It only talks to 127.0.0.1.

Last full run (1 January 2027): p4 58/58, p4 paid 22/22, p5 47/47, p6 61/61, p7 85/85, p8 136/136, p9 145/145, screenshots 32 pages with no console errors.

If a test fails: read the `✗` line (it says what was expected), then `_dev/tests/logs/` or the test's own folder for server output. Re-run the single script. A leftover test server can hold a port: it stops by itself at the end; if a script crashed, close the terminal that ran it.

## 3. Manual QA checklist

Tick each on your real app with the safety switches **off**. "Expect" = what should happen.

**Today / Personal / Inbox / Assistant / Flow / Overview**

- [ ] Today shows streak, "today's 30 minutes", My day card. Get-set-up checklist links work.
- [ ] Personal: add a task with a time → it appears in My day; tick a daily task → it moves to tomorrow. Add a habit, tick it. Add a note, pin it, search. Add a bill → Paid logs an expense.
- [ ] Inbox: paste `Riya: love this story!` → appears; **Suggest replies** shows **Copy request** (copy-paste mode); paste any JSON-like reply from ChatGPT → suggestions appear. Approve → Copy → Mark sent. **Send** is disabled / refused (publishing off).
- [ ] Assistant: "add an idea about a haunted well" → proposes an action; nothing happens until **Do it**.
- [ ] Flow: counts match the Ideas / Publish pages; clicking a box opens that page.

**Create**

- [ ] Ideas: add, bulk paste, score (copy-paste), delete.
- [ ] Studio: run agent team on an idea → steps wait with Copy request → paste replies → drafts appear; edit, approve, reject, history restore.
- [ ] Post maker, Ad maker, Repurpose: each step shows Copy request; paid "Generate" buttons are hidden or refused.
- [ ] Videos: upload an image per scene, Windows voice, **Make video** → MP4 plays (needs ffmpeg).
- [ ] Cast: add a character with a picture; pick it in the Ad maker → description appears in prompts.
- [ ] Library: upload, set licence; a file in use can't be deleted.

**Plan & post**

- [ ] Calendar: drag a draft to another day → date changes; week view; phone agenda.
- [ ] Publish: queue tabs; **Post now** is refused with "publishing is locked" while `ALLOW_PUBLISHING=no`. X → Open in X.

**Grow**

- [ ] Analytics: enter numbers for a post → charts and insights update.
- [ ] Growth: see [section 7](#7-growth-qa).
- [ ] Review, Trends (fetch on click), Voices (learn), Hook lab (make thumbnail → saved in Library), Brands (pipeline drag, pitch Copy request).

**Manage / Settings**

- [ ] Accounts, Money, Goals: add with the form (required fields marked *), Edit fills the form and highlights the row, Cancel, Delete asks first, totals update, search appears after 5 rows.
- [ ] Workflows: create from a template, Run → log shows steps; no step posts or approves.
- [ ] Automation: AI engine shows copy-paste; paid usage list is empty.
- [ ] Security, System, Phone: see sections 4–8.

## 4. Security QA

- [ ] Fresh database (or after `npm run reset-login`): the app shows **Create your account**; a weak password ("password123") is refused with a reason.
- [ ] Sign out → sign-in screen. Wrong password 5 times → "Too many wrong tries. Wait N minutes". Security → Activity shows the failures.
- [ ] "Keep me signed in" unticked → closing all browser windows and reopening after 12 h asks again (or check Security → Signed-in devices: expiry).
- [ ] **Lock now** (user menu) → lock screen; password unlocks and you're on the same page.
- [ ] Auto-lock: set 5 minutes, leave it → locks.
- [ ] 2-step: set up with an authenticator, sign out, sign in → asks for the 6-digit code; a used code is refused the second time; a recovery code works once.
- [ ] Re-auth: wait 10+ minutes after sign-in, then try Publish → Connect, Phone → Pair a phone, System → Back up now → a password box appears; cancel = nothing happens; correct password = the action continues.
- [ ] Security page: Connected accounts show "encrypted" and dots only; API keys show **Set / Not set**, never a value. View the page source / DevTools → Network → `/api/security`: no key or token values in the response.
- [ ] Open `http://127.0.0.1:3001/api/ideas` in a private window (not signed in) → `{"error":"Please sign in.","code":"auth",…}`.
- [ ] Change password → other devices are signed out (check Signed-in devices).
- [ ] From another device on Wi-Fi (with `LAN_ACCESS` off): the app doesn't answer at all.

## 5. Backup and restore QA

- [ ] System → Back up now (no password) → a `.zip` appears in Saved backups; Download works once (second click on the same link fails, that's intended).
- [ ] Back up now with a password → `.csbk`. Restore it with a **wrong** password → refused, nothing changes.
- [ ] Round trip: add an idea "BACKUP TEST" → back up → delete that idea → Restore the backup → preview shows counts → type `RESTORE` → the idea is back; you stay signed in; a "safety" backup was added to the list.
- [ ] Automatic: set Daily at the current hour, Keep 2, Save → within ~10 minutes an "auto" backup appears; after more days only 2 auto backups remain (hand-made ones stay).
- [ ] Folder: set a full path on another drive → new backups go there. A relative path or a path inside the library folder (`data\assets`) is refused.
- [ ] `npm run backup` in a terminal → prints the file name.

## 6. Background mode QA

- [ ] Stop `npm run dev`. `npm run bg:start` → "started"; open http://127.0.0.1:3001 → sign-in screen.
- [ ] `npm run bg:start` again → says it's already running. With `npm run dev` running, `bg:start` refuses ("Port 3001 is in use").
- [ ] System page shows "Background" mode, pid, log lines.
- [ ] Crash recovery: Task Manager → end the **child** node process (not the supervisor) → within a few seconds the app answers again; `bg:logs` shows the restart.
- [ ] System → Restart app → comes back in a few seconds.
- [ ] Start with Windows: switch on → `shell:startup` folder contains `Content Studio.vbs`; sign out of Windows and back in → app runs. Switch off → file gone.
- [ ] `npm run bg:stop` → stopped; `bg:status` says not running.

## 7. Growth QA

- [ ] Sample CSV: save this as `test.csv` and drop it on Growth with platform YouTube:
  ```
  Content,Video title,Video publish time,Duration,Views,Likes,Comments added
  a1,Raat Ki Kahani: The Well,"Jan 5, 2026",45,12000,800,40
  a2,Mishti steals my chair,"Jan 12, 2026",30,3000,200,12
  a3,Haunted hostel room 3,"Feb 2, 2026",58,18000,1200,90
  Total,,,,33000,2200,142
  ```
  Expect: "3 added" (Total row skipped). Importing again → 0 added, 3 updated.
- [ ] KPIs, views-over-time bars (hover shows details), What works for you tables, Best / Weakest posts update. Tabs All / YouTube / Instagram filter.
- [ ] **Suggest next posts** → Copy request (copy-paste) → paste the reply from ChatGPT → ideas appear → **Open them in Ideas** → they're in Ideas with source "growth".
- [ ] Remove one imported post → numbers recompute.
- [ ] Without connected accounts, "Read my YouTube uploads" explains what to connect; it never posts.
- [ ] Delete the test posts after.

## 8. Phone, mobile and UI QA

- [ ] Browser DevTools → device toolbar → iPhone 12 (390 px): no sideways scrolling on any page; bottom tab bar; menu slides in; forms stack in one column.
- [ ] Light and dark theme (sun / moon button) on Today, Growth, Security, System.
- [ ] Menu groups: click "Create" title → folds; reload → stays folded; open a page in that group → group shows.
- [ ] Keyboard: Tab through the sign-in form; Ctrl+K opens search; Escape closes popups.
- [ ] Phone pairing (only if you switch on `LAN_ACCESS`): follow SETUP section 12; unpaired phone gets nothing; removing the device cuts it off.

## 9. Going-live rehearsal

Only when you decide to go live; until then skip. Do it with **one** account and a **private** post:

1. Backup first.
2. `ALLOW_PUBLISHING=yes`, restart. Connect YouTube.
3. Approve one test draft with a short test video → Post now → choose **Private** → check it in YouTube Studio → delete it there.
4. Leave "post at scheduled time" off until a few manual posts have worked.
5. Paid services: set the monthly cap **before** `ALLOW_PAID_MEDIA=yes`; make one generation; check Automation → paid usage.
6. Set the switch back to `no` any time to lock again.

## 10. Reporting a problem

Note: the page, what you clicked, what you expected, what happened, the time. Attach the last lines of the `npm run dev` terminal (or `npm run bg:logs`) and a screenshot. **Never** paste your `.env`, tokens, backup passwords or recovery codes anywhere.
