/**
 * Phase 6: the tools you can pick for each job (text, image, video, voice,
 * music), and how each one likes its prompts written.
 *
 * The AI writes every scene once, as structured fields (a Shot). The
 * formatters below turn those fields into the wording each tool expects,
 * so switching from ChatGPT Images to Midjourney, or from Kling to Veo,
 * never needs another AI call.
 *
 * "inApp" means Content Studio can run the tool itself. Paid ones stay
 * locked until .env switches them on, and every paid run needs a
 * confirmation click. All other tools are copy and paste: the app gives
 * you the prompt and a link, and you upload the result back.
 */

export type ToolKind = "text" | "image" | "video" | "voice" | "music";
export type AdFormat = "9:16" | "16:9" | "1:1" | "4:5";

export type Tool = {
  id: string;
  kind: ToolKind;
  label: string;
  /** Where to open it for copy and paste. */
  link?: string;
  /** What Content Studio can run itself (see the server adapters). */
  inApp?: string;
  /** Costs money (or uses a paid plan) when run in the app. */
  paid?: boolean;
  /** Clip lengths the tool can make, in seconds (video tools). */
  durations?: number[];
  note: string;
  /** How to give this tool reference pictures so a character stays the same (Phase 7). */
  refTip?: string;
};

export const TOOLS: Tool[] = [
  // ---- Text: where the script and prompts are written ----
  {
    id: "chatgpt",
    kind: "text",
    label: "ChatGPT",
    link: "https://chatgpt.com/",
    note: "Copy and paste. Free or your ChatGPT plan.",
  },
  {
    id: "gemini-app",
    kind: "text",
    label: "Gemini app",
    link: "https://gemini.google.com/",
    note: "Copy and paste. Free.",
  },
  {
    id: "claude-app",
    kind: "text",
    label: "Claude.ai",
    link: "https://claude.ai/",
    note: "Copy and paste. Free or your Claude plan.",
  },
  {
    id: "deepseek",
    kind: "text",
    label: "DeepSeek",
    link: "https://chat.deepseek.com/",
    note: "Copy and paste. Free.",
  },
  {
    id: "copilot",
    kind: "text",
    label: "Microsoft Copilot",
    link: "https://copilot.microsoft.com/",
    note: "Copy and paste. Free.",
  },
  {
    id: "gemini-api",
    kind: "text",
    label: "Gemini API (automatic)",
    inApp: "gemini",
    note: "One click. Free key from Google AI Studio (GEMINI_API_KEY).",
  },
  {
    id: "openai-api",
    kind: "text",
    label: "OpenAI API (automatic)",
    inApp: "openai",
    paid: true,
    note: "One click. Paid: needs OPENAI_API_KEY and ALLOW_PAID_AI=yes.",
  },
  {
    id: "claude-api",
    kind: "text",
    label: "Claude API (automatic)",
    inApp: "api",
    paid: true,
    note: "One click. Paid: needs ANTHROPIC_API_KEY and ALLOW_PAID_AI=yes.",
  },
  {
    id: "claude-code",
    kind: "text",
    label: "Claude Code (automatic)",
    inApp: "claude-code",
    paid: true,
    note: "Uses a Claude plan. Needs ALLOW_PAID_AI=yes.",
  },

  // ---- Images ----
  {
    id: "chatgpt-images",
    kind: "image",
    label: "ChatGPT Images",
    link: "https://chatgpt.com/",
    inApp: "openai-image",
    paid: true,
    note: "Copy into ChatGPT, or generate in the app with the OpenAI API (paid, locked).",
    refTip: "Attach the reference pictures to your ChatGPT message and say “keep this exact character”.",
  },
  {
    id: "gemini-image",
    kind: "image",
    label: "Gemini (Nano Banana)",
    link: "https://gemini.google.com/",
    inApp: "gemini-image",
    paid: true,
    note: "Copy into Gemini, or generate in the app (paid, locked).",
    refTip: "Attach up to several reference pictures in Gemini and say “same character as in the pictures”.",
  },
  {
    id: "midjourney",
    kind: "image",
    label: "Midjourney",
    link: "https://www.midjourney.com/imagine",
    note: "Copy and paste. Your Midjourney plan.",
    refTip:
      "Upload a reference and use Midjourney's character or omni reference parameter (see its docs for your version).",
  },
  {
    id: "leonardo",
    kind: "image",
    label: "Leonardo",
    link: "https://app.leonardo.ai/",
    note: "Copy and paste. Has a free daily allowance.",
    refTip: "Use Character Reference (Image Guidance) with your reference picture.",
  },
  {
    id: "ideogram",
    kind: "image",
    label: "Ideogram",
    link: "https://ideogram.ai/",
    note: "Copy and paste. Good with text in images.",
    refTip: "Use Character reference (Remix) with your reference picture.",
  },
  {
    id: "flux",
    kind: "image",
    label: "Flux",
    link: "https://blackforestlabs.ai/",
    note: "Copy and paste (Flux in any app).",
    refTip: "Use Flux Kontext or a reference/redux image in your app.",
  },
  {
    id: "firefly",
    kind: "image",
    label: "Adobe Firefly",
    link: "https://firefly.adobe.com/",
    note: "Copy and paste. Commercially safe training data.",
    refTip: "Use a Style or Structure reference image.",
  },
  { id: "image-json", kind: "image", label: "JSON (any tool)", note: "Structured prompt for tools that accept JSON." },

  // ---- Video ----
  {
    id: "kling",
    kind: "video",
    label: "Kling",
    link: "https://app.klingai.com/",
    inApp: "kling",
    paid: true,
    durations: [5, 10],
    note: "Copy into Kling, or generate in the app with the Kling API (paid, locked).",
    refTip: "Use the approved scene image as the first frame; Kling's Elements can take extra reference pictures.",
  },
  {
    id: "veo",
    kind: "video",
    label: "Google Veo (Flow)",
    link: "https://labs.google/fx/tools/flow",
    durations: [8],
    note: "Copy and paste. Makes its own sound too.",
    refTip: "Start from the approved scene image (image to video) or use ingredients/reference images in Flow.",
  },
  {
    id: "runway",
    kind: "video",
    label: "Runway",
    link: "https://app.runwayml.com/",
    durations: [5, 10],
    note: "Copy and paste. Short motion prompts work best.",
    refTip: "Start from the approved image; Runway References can take your character picture.",
  },
  {
    id: "sora",
    kind: "video",
    label: "Sora",
    link: "https://sora.chatgpt.com/",
    durations: [5, 10, 15, 20],
    note: "Copy and paste. Your ChatGPT plan.",
    refTip: "Start from the approved image; keep the character description the same.",
  },
  {
    id: "hailuo",
    kind: "video",
    label: "Hailuo (MiniMax)",
    link: "https://hailuoai.video/",
    durations: [6, 10],
    note: "Copy and paste. Camera moves in [brackets].",
    refTip: "Use subject reference with your character picture.",
  },
  {
    id: "pika",
    kind: "video",
    label: "Pika",
    link: "https://pika.art/",
    durations: [5, 10],
    note: "Copy and paste.",
    refTip: "Use Pikascenes / ingredients with your reference picture.",
  },
  {
    id: "luma",
    kind: "video",
    label: "Luma Dream Machine",
    link: "https://dream-machine.lumalabs.ai/",
    durations: [5, 9],
    note: "Copy and paste.",
    refTip: "Use character reference with your picture.",
  },
  {
    id: "video-json",
    kind: "video",
    label: "JSON (any tool)",
    durations: [5, 10],
    note: "Structured prompt for tools that accept JSON.",
  },
  {
    id: "motion",
    kind: "video",
    label: "Free: image + slow zoom",
    inApp: "zoom",
    durations: [1, 60],
    note: "No AI video. The app moves your approved image (free, offline).",
  },

  // ---- Voice ----
  {
    id: "windows",
    kind: "voice",
    label: "Windows voice (free)",
    inApp: "windows",
    note: "Offline and free. Quality depends on installed voices.",
  },
  { id: "own", kind: "voice", label: "My own recording", note: "Record the voice-over yourself and upload it." },
  {
    id: "elevenlabs",
    kind: "voice",
    label: "ElevenLabs",
    link: "https://elevenlabs.io/app/speech-synthesis",
    inApp: "elevenlabs",
    paid: true,
    note: "Best quality, reads Hindi. In the app it is paid and locked.",
  },
  {
    id: "azure-tts",
    kind: "voice",
    label: "Azure AI Speech",
    link: "https://speech.microsoft.com/portal/voicegallery",
    inApp: "azure",
    paid: true,
    note: "Natural Hindi and Indian English voices (Swara, Madhur, Neerja). Free tier F0: 0.5M characters a month. In the app: locked until you opt in.",
  },
  {
    id: "sarvam",
    kind: "voice",
    label: "Sarvam AI (Bulbul)",
    link: "https://dashboard.sarvam.ai/",
    inApp: "sarvam",
    paid: true,
    note: "Made for Indian languages: very natural Hindi and Hinglish. In the app: paid and locked.",
  },
  {
    id: "gemini-tts",
    kind: "voice",
    label: "Gemini speech (API)",
    link: "https://aistudio.google.com/generate-speech",
    inApp: "gemini-tts",
    paid: true,
    note: "Google's AI voices, reads Hindi, can follow a style like 'whisper' or 'excited'. Copy into AI Studio for free, or run in the app (locked).",
  },
  {
    id: "ai-studio-tts",
    kind: "voice",
    label: "Google AI Studio speech",
    link: "https://aistudio.google.com/generate-speech",
    note: "Copy and paste. Free in AI Studio.",
  },
  {
    id: "edge-read-aloud",
    kind: "voice",
    label: "Microsoft Edge Read Aloud",
    link: "https://www.microsoft.com/edge",
    note: "Free natural voices (Hindi too). Paste the text into a page and record it with your sound recorder.",
  },
  {
    id: "murf",
    kind: "voice",
    label: "Murf AI",
    link: "https://murf.ai/",
    note: "Copy and paste. Studio voices, Hindi available.",
  },
  { id: "speechify", kind: "voice", label: "Speechify", link: "https://speechify.com/", note: "Copy and paste." },
  {
    id: "narakeet",
    kind: "voice",
    label: "Narakeet",
    link: "https://www.narakeet.com/",
    note: "Copy and paste. Many Hindi voices, pay per minute.",
  },
  {
    id: "wellsaid",
    kind: "voice",
    label: "WellSaid",
    link: "https://wellsaidlabs.com/",
    note: "Copy and paste. Ad-style English voices.",
  },
  {
    id: "ttsmaker",
    kind: "voice",
    label: "TTSMaker",
    link: "https://ttsmaker.com/",
    note: "Copy and paste. Free with a daily limit.",
  },
  {
    id: "canva-tts",
    kind: "voice",
    label: "Canva text to speech",
    link: "https://www.canva.com/",
    note: "Copy and paste into a Canva video.",
  },
  {
    id: "capcut",
    kind: "voice",
    label: "CapCut text to speech",
    link: "https://www.capcut.com/",
    note: "Copy and paste into CapCut.",
  },

  // ---- Music ----
  {
    id: "library",
    kind: "music",
    label: "My library",
    inApp: "library",
    note: "Pick a track you already added to the Library.",
  },
  {
    id: "suno",
    kind: "music",
    label: "Suno",
    link: "https://suno.com/create",
    note: "Copy the music prompt. Check Suno's licence for ads.",
  },
  { id: "udio", kind: "music", label: "Udio", link: "https://www.udio.com/", note: "Copy the music prompt." },
  {
    id: "yt-audio",
    kind: "music",
    label: "YouTube Audio Library",
    link: "https://www.youtube.com/audiolibrary",
    note: "Free tracks. Download one and add it to the Library.",
  },
  { id: "no-music", kind: "music", label: "No music", note: "Voice only." },
];

export type ToolChoice = Record<ToolKind, string>;

/** Your defaults: ChatGPT for text and images, Kling for video. */
export const DEFAULT_TOOLS: ToolChoice = {
  text: "chatgpt",
  image: "chatgpt-images",
  video: "kling",
  voice: "windows",
  music: "library",
};

export const toolsOf = (kind: ToolKind) => TOOLS.filter((t) => t.kind === kind);
export const getTool = (id: string | undefined, kind: ToolKind): Tool =>
  TOOLS.find((t) => t.id === id && t.kind === kind) ?? TOOLS.find((t) => t.id === DEFAULT_TOOLS[kind])!;

/** Keeps only known tool ids, filling gaps with the defaults. */
export function cleanTools(x: unknown): ToolChoice {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_TOOLS };
  for (const k of Object.keys(out) as ToolKind[]) if (typeof o[k] === "string") out[k] = getTool(o[k] as string, k).id;
  return out;
}

// ---- Ad project shapes (shared by server and client) ----

export type Shot = {
  subject: string;
  action: string;
  setting: string;
  camera: string;
  lighting: string;
  mood: string;
  /** How things move during the clip (video prompts). */
  motion: string;
  /** What to keep out of the picture. */
  negative: string;
};

export type Style = {
  look: string;
  palette: string;
  /** Fixed description of the main character, repeated in every prompt for consistency. */
  character: string;
  /** Fixed description of the product, repeated in every prompt. */
  product: string;
};

export const EMPTY_STYLE: Style = { look: "", palette: "", character: "", product: "" };
export const EMPTY_SHOT: Shot = {
  subject: "",
  action: "",
  setting: "",
  camera: "",
  lighting: "",
  mood: "",
  motion: "",
  negative: "",
};

// ---- Formatters ----

const clean = (s: string | undefined) =>
  (s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "");
const join = (parts: (string | undefined)[], sep = ". ") => parts.map(clean).filter(Boolean).join(sep);
const sentence = (s: string) => (s ? cap(s) + "." : "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const FORMAT_WORD: Record<AdFormat, string> = {
  "9:16": "vertical 9:16",
  "16:9": "horizontal 16:9",
  "1:1": "square 1:1",
  "4:5": "portrait 4:5",
};
const NO_TEXT = "no text, no letters, no logos other than the product's, no watermark";

/** The clip length a video tool can make that best covers the scene. */
export function clipSeconds(toolId: string, seconds: number): number {
  const d = getTool(toolId, "video").durations ?? [5, 10];
  return d.find((x) => x >= seconds) ?? d[d.length - 1];
}

type Ctx = { shot: Shot; style: Style; format: AdFormat; seconds: number; n: number };

const consistency = (style: Style) =>
  join([
    style.character && `Same character in every scene: ${style.character}`,
    style.product && `Product: ${style.product}`,
  ]);

export function imagePrompt(toolId: string, c: Ctx): string {
  const { shot, style, format } = c;
  const visual = join([shot.subject, shot.action && shot.action, shot.setting && `Setting: ${shot.setting}`]);
  const neg = join([shot.negative, NO_TEXT], ", ");
  switch (toolId) {
    case "midjourney":
      return `${join([shot.subject, shot.action, shot.setting, shot.camera, shot.lighting, shot.mood, style.look, style.palette, style.character, style.product], ", ")} --ar ${format} --style raw --no ${join([shot.negative, "text, watermark"], ", ")}`;
    case "leonardo":
    case "flux":
    case "firefly":
      return `${join([visual, shot.camera, shot.lighting, shot.mood && `Mood: ${shot.mood}`, style.look && `Style: ${style.look}`, style.palette && `Colours: ${style.palette}`, consistency(style)])}.\n\nNegative prompt: ${neg}\nAspect ratio: ${format}`;
    case "ideogram":
      return `${join([visual, shot.camera, shot.lighting, shot.mood && `Mood: ${shot.mood}`, style.look, consistency(style)])}. Aspect ratio ${format}. Avoid: ${neg}.`;
    case "image-json":
      return JSON.stringify(
        {
          scene: c.n,
          aspect_ratio: format,
          subject: shot.subject,
          action: shot.action,
          setting: shot.setting,
          camera: shot.camera,
          lighting: shot.lighting,
          mood: shot.mood,
          style: style.look,
          palette: style.palette,
          character: style.character,
          product: style.product,
          negative: neg,
        },
        null,
        2,
      );
    case "gemini-image":
    case "chatgpt-images":
    default:
      // ChatGPT Images and Gemini both prefer a plain, descriptive paragraph.
      return [
        `Create a ${FORMAT_WORD[format]} photorealistic image.`,
        sentence(visual),
        sentence(
          join([
            shot.camera && `Camera: ${shot.camera}`,
            shot.lighting && `Lighting: ${shot.lighting}`,
            shot.mood && `Mood: ${shot.mood}`,
          ]),
        ),
        sentence(join([style.look && `Style: ${style.look}`, style.palette && `Colour palette: ${style.palette}`])),
        sentence(consistency(style)),
        `Avoid: ${neg}.`,
      ]
        .filter(Boolean)
        .join(" ");
  }
}

export function videoPrompt(toolId: string, c: Ctx): string {
  const { shot, style, format } = c;
  const secs = clipSeconds(toolId, c.seconds);
  const motion = join([shot.action, shot.motion]);
  const neg = join([shot.negative, "morphing, extra fingers, distorted face, flicker, text, watermark"], ", ");
  switch (toolId) {
    case "kling":
      return [
        `Prompt: ${join([shot.subject, motion, shot.setting, shot.camera && `Camera: ${shot.camera}`, shot.lighting, shot.mood && `Mood: ${shot.mood}`, style.look, consistency(style)])}.`,
        `Negative prompt: ${neg}`,
        `Mode: image to video (use the approved scene ${c.n} image as the first frame)`,
        `Duration: ${secs}s · Aspect ratio: ${format}`,
      ].join("\n");
    case "veo":
      return `${join([`A ${FORMAT_WORD[format]} cinematic shot`, shot.subject, motion, shot.setting, shot.camera && `Camera: ${shot.camera}`, shot.lighting && `Lighting: ${shot.lighting}`, shot.mood && `Mood: ${shot.mood}`, style.look, consistency(style)])}. Audio: soft ambient sound only, no dialogue, no music. Length ${secs} seconds. Avoid: ${neg}.`;
    case "runway":
      // Runway image-to-video: describe the motion, not the picture (the image already shows it).
      return `${join([shot.camera || "The camera slowly pushes in", motion, shot.mood && `${shot.mood} feel`])}. ${secs} seconds.`;
    case "hailuo": {
      const cam = shot.camera ? `[${clean(shot.camera)}] ` : "";
      return `${cam}${join([shot.subject, motion, shot.setting, shot.lighting, shot.mood, style.look])}.`;
    }
    case "sora":
      return `${join([shot.setting && `Scene: ${shot.setting}`, shot.subject, motion, shot.camera && `Camera: ${shot.camera}`, shot.lighting && `Lighting: ${shot.lighting}`, shot.mood && `Mood: ${shot.mood}`, style.look && `Style: ${style.look}`, consistency(style)])}. ${FORMAT_WORD[format]}, ${secs} seconds. Avoid: ${neg}.`;
    case "pika":
    case "luma":
      return `${join([shot.subject, motion, shot.setting, shot.camera, shot.lighting, shot.mood, style.look])}. ${FORMAT_WORD[format]}, ${secs}s. Avoid: ${neg}.`;
    case "motion":
      return `No AI video: the app shows the approved image with a slow zoom for ${c.seconds} seconds.`;
    case "video-json":
    default:
      return JSON.stringify(
        {
          scene: c.n,
          mode: "image_to_video",
          first_frame: `scene ${c.n} image`,
          duration_seconds: secs,
          aspect_ratio: format,
          subject: shot.subject,
          action: shot.action,
          motion: shot.motion,
          camera: shot.camera,
          setting: shot.setting,
          lighting: shot.lighting,
          mood: shot.mood,
          style: style.look,
          character: style.character,
          product: style.product,
          negative_prompt: neg,
        },
        null,
        2,
      );
  }
}

/** Voice-over text for a copy-paste voice tool, with delivery notes. */
export function voicePrompt(toolId: string, lines: string[], tone: string): string {
  const text = lines.filter(Boolean).join("\n\n");
  if (toolId === "ai-studio-tts")
    return `Read this as a ${tone || "warm, confident"} advert voice-over, clear and well paced:\n\n${text}`;
  return text;
}

/** Voices for the in-app speech services (Phase 7). First = default. */
export const TTS_VOICES: Record<string, { id: string; label: string; lang: string }[]> = {
  azure: [
    { id: "hi-IN-SwaraNeural", label: "Swara (Hindi, female)", lang: "hi-IN" },
    { id: "hi-IN-MadhurNeural", label: "Madhur (Hindi, male)", lang: "hi-IN" },
    { id: "hi-IN-AnanyaNeural", label: "Ananya (Hindi, female)", lang: "hi-IN" },
    { id: "hi-IN-AaravNeural", label: "Aarav (Hindi, male)", lang: "hi-IN" },
    { id: "en-IN-NeerjaNeural", label: "Neerja (Indian English, female)", lang: "en-IN" },
    { id: "en-IN-PrabhatNeural", label: "Prabhat (Indian English, male)", lang: "en-IN" },
    { id: "en-US-ChristopherNeural", label: "Christopher (US English, male)", lang: "en-US" },
  ],
  "gemini-tts": ["Kore", "Puck", "Charon", "Zephyr", "Fenrir", "Leda", "Aoede", "Orus", "Enceladus", "Sulafat"].map(
    (v) => ({ id: v, label: v, lang: "auto" }),
  ),
  sarvam: [
    "shubh",
    "aditya",
    "ritu",
    "priya",
    "neha",
    "rahul",
    "pooja",
    "rohan",
    "simran",
    "kavya",
    "amit",
    "ishita",
  ].map((v) => ({ id: v, label: v[0].toUpperCase() + v.slice(1), lang: "hi-IN" })),
};
