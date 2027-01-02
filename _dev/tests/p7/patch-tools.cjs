const fs = require("fs");
const f = "shared/tools.ts";
let s = fs.readFileSync(f, "utf8");
const rep = (a, b) => { if (!s.includes(a)) throw new Error("missing " + a.slice(0, 50)); s = s.replace(a, b); };
rep(`export type AdFormat = "9:16" | "16:9" | "1:1";`, `export type AdFormat = "9:16" | "16:9" | "1:1" | "4:5";`);
rep(`  durations?: number[];
  note: string;`, `  durations?: number[];
  note: string;
  /** How to give this tool reference pictures so a character stays the same (Phase 7). */
  refTip?: string;`);
rep(`  "1:1": "square 1:1",
};`, `  "1:1": "square 1:1",
  "4:5": "portrait 4:5",
};`);
rep(`  {
    id: "ai-studio-tts",
    kind: "voice",
    label: "Google AI Studio speech",
    link: "https://aistudio.google.com/generate-speech",
    note: "Copy and paste. Free in AI Studio.",
  },`, `  {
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
  { id: "murf", kind: "voice", label: "Murf AI", link: "https://murf.ai/", note: "Copy and paste. Studio voices, Hindi available." },
  { id: "speechify", kind: "voice", label: "Speechify", link: "https://speechify.com/", note: "Copy and paste." },
  { id: "narakeet", kind: "voice", label: "Narakeet", link: "https://www.narakeet.com/", note: "Copy and paste. Many Hindi voices, pay per minute." },
  { id: "wellsaid", kind: "voice", label: "WellSaid", link: "https://wellsaidlabs.com/", note: "Copy and paste. Ad-style English voices." },
  { id: "ttsmaker", kind: "voice", label: "TTSMaker", link: "https://ttsmaker.com/", note: "Copy and paste. Free with a daily limit." },
  { id: "canva-tts", kind: "voice", label: "Canva text to speech", link: "https://www.canva.com/", note: "Copy and paste into a Canva video." },`);

// Reference tips on image and video tools.
const tips = {
  "chatgpt-images": "Attach the reference pictures to your ChatGPT message and say “keep this exact character”.",
  "gemini-image": "Attach up to several reference pictures in Gemini and say “same character as in the pictures”.",
  midjourney: "Upload a reference and use Midjourney's character or omni reference parameter (see its docs for your version).",
  leonardo: "Use Character Reference (Image Guidance) with your reference picture.",
  ideogram: "Use Character reference (Remix) with your reference picture.",
  flux: "Use Flux Kontext or a reference/redux image in your app.",
  firefly: "Use a Style or Structure reference image.",
  kling: "Use the approved scene image as the first frame; Kling's Elements can take extra reference pictures.",
  veo: "Start from the approved scene image (image to video) or use ingredients/reference images in Flow.",
  runway: "Start from the approved image; Runway References can take your character picture.",
  sora: "Start from the approved image; keep the character description the same.",
  hailuo: "Use subject reference with your character picture.",
  pika: "Use Pikascenes / ingredients with your reference picture.",
  luma: "Use character reference with your picture.",
};
for (const [id, tip] of Object.entries(tips)) {
  const at = s.indexOf(`id: "${id}"`);
  if (at < 0) throw new Error("tool " + id);
  const n = s.indexOf('note: "', at);
  const end = s.indexOf('"', n + 7);
  s = s.slice(0, end + 1) + `, refTip: "${tip}"` + s.slice(end + 1);
}
fs.writeFileSync(f, s);
console.log("ok");
