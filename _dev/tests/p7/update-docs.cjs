const fs = require("fs");
const f = "content-studio-project-brief.md";
let s = fs.readFileSync(f, "utf8");
const rep = (a, b) => {
  if (!s.includes(a)) throw new Error("anchor not found: " + a.slice(0, 60));
  s = s.replace(a, b);
};
// Product table
rep(
  "| Calendar | Schedule, streak,",
  `| Assistant | Ask in my own words; it proposes actions I run with one click | Yes: Assistant page (Phase 7); never posts, approves or spends |
| Flow | One picture of all work: where it is, what needs me, what failed | Yes: Flow page (Phase 7) |
| Post maker | Topic → slides, captions per platform, hashtags, thread → finished slide images → drafts | Yes: Post maker page (Phase 7); carousels, single posts, stories, threads |
| Repurpose | One piece (transcript, draft, ad, post) → Short, Reel, LinkedIn, X thread, newsletter, podcast…; cut long videos into Shorts | Yes: Repurpose page with clip cutter (Phase 7) |
| Workflows | My own automations: trigger + steps (pick idea → team → post → repurpose → schedule) | Yes: Workflows page (Phase 7) |
| Cast | Consistent characters, pets and products: fixed description + reference pictures | Yes: Cast page (Phase 7), used by Ad maker and Post maker |
| Calendar | Schedule, streak,`,
);
// Architecture
rep(
  "- Keys stay in `.env`, never shared.",
  `- Phase 7: **assistant** (\`server/assistant.ts\`, prompt \`chat.md\`): a chat message becomes an \`ai_task\`; the reply is text plus proposed actions from a fixed list (add idea, agent team, drafts, ad, post, repurpose, schedule, run workflow, score, open page). Actions run only when clicked. **Workflows** (\`server/workflows.ts\`): trigger (manual, daily, weekly, when an idea is added) + up to 12 steps, run by the job worker one step at a time; a step that needs the AI waits and the run carries on when the task or agent run finishes. No step publishes, approves or spends. **Flow** (\`server/flow.ts\`) counts work per stage. **Post maker** (\`server/posts.ts\`, prompt \`post-plan.md\`) draws the text on slides with ffmpeg + libass (free). **Repurpose** (\`server/repurpose.ts\`, prompt \`repurpose.md\`) and the clip cutter (ffmpeg crop to 9:16 with sound). **Cast** (\`server/cast.ts\`): the description fills the style guide; in-app ChatGPT Images send the reference pictures through the OpenAI image edits endpoint. **Text to speech**: Azure AI Speech, Gemini speech and Sarvam AI, locked like Phase 4 with one \`TTS_MONTHLY_CHARS\` cap.
- Keys stay in \`.env\`, never shared.`,
);
// Tables
rep("`ad_clips` (paid Kling requests);", "`ad_clips` (paid Kling requests), `characters` (cast), `post_projects`, `repurposes`, `workflows`, `workflow_runs`, `chat_messages`; `ad_projects` has `characterId`;");
// Tree
rep(
  "pages/ (Today, Ideas, Studio, Ad maker, Videos, Library, Calendar, Publish, Analytics, Review, Brands, …)",
  "pages/ (Today, Assistant, Flow, Ideas, Studio, Post maker, Ad maker, Repurpose, Videos, Cast, Library, Calendar, Publish, Analytics, Review, Brands, Workflows, …)",
);
rep(
  "ads.ts + adMedia.ts (ad maker), settings.ts",
  "ads.ts + adMedia.ts (ad maker), posts.ts, repurpose.ts, cast.ts, workflows.ts, assistant.ts, flow.ts, slots.ts (Phase 7), settings.ts",
);
rep("ad-script, ad-plan, ad-scene\n", "ad-script, ad-plan, ad-scene, post-plan, repurpose, chat\n");
// Phase row
rep(
  "Needs a first real ad made with ChatGPT Images + Kling |",
  `Needs a first real ad made with ChatGPT Images + Kling |
| 7 | Pro + tools | Assistant, flow view, custom workflows, social post maker, reuse and repurpose, consistent characters, text to speech | Say what I want, click, and the work moves on by itself up to my approval | **Built and tested with a stand-in AI and fake OpenAI / speech servers**. Needs a first real carousel and a first real workflow run |`,
);
// What Phase 7 does
rep(
  "## 9. Working routine",
  `### What Phase 7 does
- **Assistant** (top of the menu): type what I want in English, Hindi or Hinglish ("make a carousel about my cat and put it on the calendar"). It knows my ideas, drafts, calendar, ads, posts, workflows and numbers, answers, and proposes actions as buttons: **Do it**, **Skip**, or **Do all**. Nothing runs before I click; it can't post, approve or spend money. Each done action has an **Open** button to the page.
- **Flow**: three lanes (ideas → agent team → drafts → approved → scheduled → posted; the makers; automation) with counts, "needs you" and "failed" marks, and a list of everything that needs attention. Click any box to go there.
- **Workflows**: my own automations. Trigger: when I click Run, every day at a time, every week on a day, or when I add an idea. Steps (up to 12): add an idea, pick the best idea, write drafts, run the agent team, make an ad plan (optionally approve the script and plan scenes), make a social post, repurpose, schedule the drafts (free days, at most 2 a day, my best hour), leave a note. 4 templates. Each run has a log; a run waits where the AI needs a paste and carries on by itself afterwards. **Workflows never approve, post or spend**: approving stays my job.
- **Post maker**: topic, type (carousel, single post, story, text thread), slides, language, size (4:5, 1:1, 9:16), platforms, tone, call to action, optional cast member. The AI plans a cover, one idea per slide and a call-to-action slide, captions per platform, hashtags, a thread version and alt text. Per slide: edit text, copy the picture prompt for my image app, upload, or make it in the app (paid, locked). **Make finished slides** draws the text on each picture on this computer (free). **Send to drafts** makes one draft per platform with the cover attached. Rework with a note.
- **Repurpose**: start from pasted text or a transcript, a draft, a post, an ad or a video script. Make a YouTube Short script, Reel, LinkedIn post, X thread, carousel, newsletter, Facebook post or podcast script, in the same language or English / Hindi / Hinglish. Every piece becomes a draft. With timestamps the AI suggests Short-sized moments, and the **clip cutter** cuts parts of a library video into 9:16 (or 1:1, 4:5, 16:9) clips with sound (free, ffmpeg).
- **Cast (consistent characters)**: save a character, pet or product once with a fixed description and up to 8 reference pictures (plus an optional https link for tools that want an image URL). Pick it in the Ad maker or Post maker: the description is written into every prompt and wins over the AI's own wording, and in-app ChatGPT Images send the reference pictures. A **character-sheet prompt** (front, side, back, expressions) makes the first reference, and tips explain how to use references in ChatGPT, Gemini, Midjourney, Leonardo, Ideogram, Flux, Firefly, Kling, Veo, Runway and others.
- **Text to speech**: an "AI voice service" box in Ad maker → Voice & video and in Videos: **Azure AI Speech** (Hindi and Indian-English neural voices; free tier 0.5M characters a month), **Gemini speech** (with a "how to say it" style line), **Sarvam AI** (Indian voices). Long scripts are split and joined into one MP3 on this computer. Locks: \`ALLOW_PAID_MEDIA=yes\` plus the key, a confirmation every time, \`TTS_MONTHLY_CHARS\`, every call logged. More voice apps (ElevenLabs, Murf, PlayHT, WellSaid, Speechify, Narakeet, CapCut…) are in the tool list for copy and paste.
- Safety: everything new is free by default and works by copy and paste; paid parts stay locked. The test suite runs only against a stand-in AI and fake servers on 127.0.0.1.
- Sources: learn.microsoft.com (Azure Speech REST text to speech), ai.google.dev (Gemini speech generation), docs.sarvam.ai (text to speech), developers.openai.com (image edits with reference images).
- Limits: not yet tried with real speech or image accounts. Character consistency with references is much better but still not perfect in every tool. Timed workflows run only while the app is running. The assistant needs one paste per message in copy-paste mode (none with a free Gemini key).

## 9. Working routine`,
);
rep(
  "- Daily, 30 minutes: open **Today**",
  "- Daily, 30 minutes: open **Today** (or ask the **Assistant**, check **Flow**)",
);
fs.writeFileSync(f, s);
console.log("brief updated");
