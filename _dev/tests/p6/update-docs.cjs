const fs = require("fs");
const edit = (file, pairs) => {
  let s = fs.readFileSync(file, "utf8");
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(file + " missing: " + a.slice(0, 60));
    s = s.replace(a, b);
  }
  fs.writeFileSync(file, s);
};

edit(".env.example", [
  [`# Which engine the agent team uses: manual | gemini | claude-code | api
# Leave empty: gemini if GEMINI_API_KEY is set, otherwise manual (copy and paste, free).`,
   `# Which engine the agent team uses: manual | gemini | claude-code | api | openai
# Leave empty: gemini if GEMINI_API_KEY is set, otherwise manual (copy and paste, free).
# You can also pick the engine in the app (Automation → AI engine); that choice wins over this line.`],
  [`# SAFETY SWITCH. claude-code uses up a Claude plan's usage and api costs money per request.
# Both stay locked`, `# SAFETY SWITCH. claude-code uses up a Claude plan's usage; api and openai cost money per request.
# All three stay locked`],
  [`ANTHROPIC_EFFORT=medium
`, `ANTHROPIC_EFFORT=medium

# openai (needs ALLOW_PAID_AI=yes): OpenAI API, billed per token to YOUR account.
# The same key is used for ChatGPT Images in the Ad maker (Phase 6, needs ALLOW_PAID_MEDIA=yes).
# Model names change often: check platform.openai.com/docs/models and set yours here.
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5-mini
`],
  [`APP_SECRET=`, `APP_SECRET=

# ── Ad maker (Phase 6) — copy and paste works with no keys at all ───────────
# Pick your apps (ChatGPT Images, Midjourney, Kling, Veo, Runway…) in the app:
# the prompts are written for each one. The two in-app generators below are
# PAID and use the same locks as Phase 4: ALLOW_PAID_MEDIA=yes + key, a
# confirmation on every click, optional monthly caps, every call logged.
#
# ChatGPT Images via the OpenAI Images API (uses OPENAI_API_KEY above).
# Check the current image model name in OpenAI's docs; older ones are retired over time.
OPENAI_IMAGE_MODEL=gpt-image-2
OPENAI_IMAGE_QUALITY=medium
# (IMAGE_MONTHLY_LIMIT above caps Gemini + OpenAI images together.)
#
# Kling image-to-video: app.klingai.com → developer platform → API Keys.
# Each clip (5 or 10 seconds) is billed by Kling when it is accepted.
KLING_API_KEY=
KLING_MODEL=kling-2.6
KLING_RESOLUTION=720p
KLING_MONTHLY_CLIPS=`],
]);

const B = "content-studio-project-brief.md";
edit(B, [
  [`| Video maker | Scenes, images, voice-over, music, captions → MP4 | Yes: Videos page, assembled locally with free ffmpeg (Phase 3) |
| Calendar | Schedule, streak, "today's 30 minutes" view | Yes: Calendar (14 days), Today page with streak; planner fills dates |`,
   `| Video maker | Scenes, images, voice-over, music, captions → MP4 | Yes: Videos page, assembled locally with free ffmpeg (Phase 3) |
| Ad maker | One brief → script → scenes → image and video prompts per tool → approved images and clips → MP4 and post kit | Yes: Ad maker page (Phase 6); pick ChatGPT / Gemini / Midjourney… for images and Kling / Veo / Runway… for video |
| Calendar | Schedule, streak, "today's 30 minutes" view | Yes: Calendar (month and week, drag to reschedule), Today page with streak; planner fills dates |`],
  [`  - \`api\`: Claude API, billed separately.
  - **Safety switch:** \`claude-code\` and \`api\` only run`,
   `  - \`api\`: Claude API, billed separately.
  - \`openai\`: OpenAI API, billed separately (Phase 6).
  - The engine can also be picked in the app (Automation → AI engine); each ad can use its own (its "Script & prompts" tool).
  - **Safety switch:** \`claude-code\`, \`api\` and \`openai\` only run`],
  [`- Keys stay in \`.env\`, never shared.`,
   `- Ad maker (Phase 6): \`shared/tools.ts\` lists the tools for text, images, video, voice and music and writes each scene's prompt in that tool's style from one structured shot (subject, action, setting, camera, lighting, mood, motion, things to avoid), so switching tools needs no AI call. Each AI step is an \`ai_task\` (copy-paste or automatic). Optional paid in-app generators: ChatGPT Images (OpenAI Images API) and Kling image-to-video (API key, polled in the background); same locks as Phase 4 plus \`KLING_MONTHLY_CLIPS\`. The final MP4 reuses the Phase 3 renderer, which now also takes video clips and 16:9 / 1:1 sizes. Code in \`server/ads.ts\`, \`server/adMedia.ts\`.
- Keys stay in \`.env\`, never shared.`],
  [`\`connections\` (encrypted sign-ins per platform), \`publications\` (every publish attempt and its link);`,
   `\`connections\` (encrypted sign-ins per platform), \`publications\` (every publish attempt and its link), \`ad_projects\` (brief, tools, script, style guide, scenes, post kit), \`ad_clips\` (paid Kling requests);`],
  [`pages/ (Today, Ideas, Studio, Videos, Library,`, `pages/ (Today, Ideas, Studio, Ad maker, Videos, Library,`],
  [`                assets.ts, analytics.ts, brands.ts, routes/, cli/daily.ts
  shared/       types used by both sides
  prompts/      researcher, scriptwriter, director, captions, planner, score, drafts (quick), review, pitch`,
   `                assets.ts, analytics.ts, brands.ts, ads.ts + adMedia.ts (ad maker), settings.ts, routes/, cli/daily.ts
  shared/       types used by both sides; tools.ts (tool list and prompt formats)
  prompts/      researcher, scriptwriter, director, captions, planner, score, drafts (quick), review, pitch, ad-script, ad-plan, ad-scene`],
  [`| 5 | Pro | Official publishing APIs, scheduling, new UI | Approved posts publish reliably | **Built and tested against fake platform servers**; new responsive UI. Needs my own developer apps and a first real (private) upload |`,
   `| 5 | Pro | Official publishing APIs, scheduling, new UI | Approved posts publish reliably | **Built and tested against fake platform servers**; new responsive UI. Needs my own developer apps and a first real (private) upload |
| 6 | Pro + tools | Ad maker: step-by-step ad video from one brief, selectable text / image / video / voice / music tools | An ad goes from idea to MP4 and post kit in one flow | **Built and tested with a stand-in AI and fake OpenAI / Kling servers**. Needs a first real ad made with ChatGPT Images + Kling |`],
  [`## 9. Working routine`, `### What Phase 6 does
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
- **In-app generation (paid, off by default)**: ChatGPT Images through the OpenAI Images API, Gemini images, and Kling image-to-video. Locks: \`ALLOW_PAID_MEDIA=yes\` plus the key, a "this costs money" confirmation every time, monthly caps (\`IMAGE_MONTHLY_LIMIT\`, \`KLING_MONTHLY_CLIPS\`), every call logged. Without them everything still works by copy and paste.
- Copy-paste cost: about 2 pastes per ad (script, scene plan) plus one per rework. With a free Gemini key the AI steps run by themselves.
- Sources: kling.ai/document-api (authentication with an API key, image-to-video, query task), developers.openai.com/api/reference/resources/images/methods/generate and the image-generation guide.
- Limits: AI video inside the app needs paid Kling credits; other video tools are copy and paste. Character consistency across AI images is good but not perfect; the fixed character description helps, and a reference image in the tool helps more. OpenAI's image model names change: set \`OPENAI_IMAGE_MODEL\` to a current one. OpenAI's speech models are being retired, so OpenAI voice is not offered. Not yet tried with real OpenAI or Kling accounts.

## 9. Working routine`],
  [`- Weekend, 2–3 hours: make images, record voice-overs, make videos (Videos page), pitch brands.`,
   `- Weekend, 2–3 hours: make images, record voice-overs, make videos (Videos page) and ads (Ad maker), pitch brands.`],
]);
console.log("docs updated");
