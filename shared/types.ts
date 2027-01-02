import type { AdFormat, Shot, Style, ToolChoice } from "./tools.ts";

export const DRAFT_STATUSES = ["draft", "approved", "rejected", "posted"] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const IDEA_STATUSES = ["new", "scored", "in-progress", "drafted", "archived"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

export type Idea = {
  id: number;
  text: string;
  language: string | null;
  tone: string | null;
  format: string | null;
  score: number | null;
  tags: string; // JSON array of strings
  scoreReason: string | null;
  voiceId?: number | null;
  source?: string | null;
  status: IdeaStatus;
  created: string;
};

export type Draft = {
  id: number;
  ideaId: number;
  platform: string;
  title: string;
  body: string;
  status: DraftStatus;
  created: string;
  updated: string;
  posted: string | null;
};

/** A draft as listed across the app: joined with its idea, schedule date and latest views. */
export type DraftListItem = Draft & {
  idea: string;
  date: string | null;
  time?: string | null;
  views: number | null;
  /** Public link once published from the app. */
  url?: string | null;
};

export type Version = { id: number; draftId: number; title: string; body: string; created: string };

export const ASSET_KINDS = ["image", "audio", "video"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export type Asset = {
  id: number;
  ideaId: number | null;
  file: string;
  kind: AssetKind;
  name: string | null;
  mime: string | null;
  size: number | null;
  /** Where it came from: "own recording", "rendered", a tool name, a URL… */
  source: string | null;
  /** Usage rights: "own", "CC0", "licensed from …", "creator permission" … */
  licence: string | null;
  notes: string | null;
  created: string;
};

export type JobStatus = "queued" | "running" | "done" | "failed";
export type Job = {
  id: number;
  type: string;
  payload: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  result: string | null;
  error: string | null;
  created: string;
  started: string | null;
  finished: string | null;
};

export type ProviderName = "manual" | "gemini" | "claude-code" | "api" | "openai";
export type ProviderInfo = {
  name: ProviderName;
  label: string;
  automatic: boolean;
  canSearch: boolean;
  /** Set when the configured provider is locked or unknown and copy-paste is used instead. */
  blocked: string | null;
};

/** One generated piece of content before it is saved as a draft. */
export type DraftInput = { platform: string; title: string; body: string };

/** Agent roles, in the order the chain runs them. */
export const ROLES = ["researcher", "scriptwriter", "director", "captions", "planner"] as const;
export type Role = (typeof ROLES)[number];

export type StepStatus = "pending" | "running" | "waiting" | "done" | "failed";
export type Step = {
  id: number;
  runId: number;
  position: number;
  role: Role;
  status: StepStatus;
  /** Only filled while waiting for a pasted reply (manual provider). */
  prompt: string | null;
  output: string | null;
  summary: string | null;
  error: string | null;
  provider: string | null;
  started: string | null;
  finished: string | null;
};

export type RunStatus = "running" | "waiting" | "done" | "failed";
export type Run = {
  id: number;
  ideaId: number;
  status: RunStatus;
  source: string;
  error: string | null;
  created: string;
  finished: string | null;
};
export type RunWithSteps = Run & { steps: Step[]; idea?: string };

export type Scene = {
  narration: string;
  visual: string;
  seconds?: number;
  /** Asset id of the image shown in this scene; none = plain background. */
  image?: number | null;
  /** Asset id of a video clip for this scene (Phase 6); used instead of the image. */
  clip?: number | null;
};
export type Script = {
  id: number;
  title: string;
  script: string;
  look: string | null;
  scenes: string | null; // JSON Scene[]
  ideaId: number | null;
  voiceAssetId: number | null;
  musicAssetId: number | null;
  /** "9:16" (default), "16:9" or "1:1". */
  format?: string;
  created: string;
};

export type RenderStatus = "queued" | "running" | "done" | "failed";
export type Render = {
  id: number;
  scriptId: number;
  status: RenderStatus;
  assetId: number | null;
  options: string; // JSON RenderOptions
  seconds: number | null;
  warnings: string | null;
  error: string | null;
  created: string;
  finished: string | null;
  file?: string | null;
};
export type RenderOptions = { captions: boolean; musicVolume: number };

export type MediaStatus = {
  ffmpeg: string | null;
  voices: { name: string; culture: string }[];
  hindiVoice: boolean;
};

export type DailySettings = {
  enabled: boolean;
  time: string; // HH:MM, local
  count: number;
  lastRun: string | null; // YYYY-MM-DD, local
};

// ---- Phase 4: analytics, weekly review, brand CRM ----

/** A posted draft with its latest numbers. */
export type PostStat = {
  id: number;
  platform: string;
  title: string;
  idea: string;
  tags: string[];
  language: string | null;
  score: number | null;
  posted: string | null; // local date
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  retention: number | null;
};

/** Posts grouped by platform, tag, language or weekday. */
export type StatGroup = {
  key: string;
  posts: number;
  measured: number;
  views: number;
  avgViews: number | null;
  /** (likes + comments + shares + saves) / views, in %. */
  engagement: number | null;
  avgRetention: number | null;
};

export type FollowerGrowth = {
  channelId: number;
  name: string;
  platform: string | null;
  start: number | null;
  end: number | null;
  growth: number | null;
};

export type PeriodStats = {
  start: string;
  end: string;
  posts: number;
  /** Posts that have numbers entered. */
  measured: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  avgViews: number | null;
  engagement: number | null;
  avgRetention: number | null;
  /** Drafts that were scheduled in the period (posted or not). */
  scheduled: number;
  byPlatform: StatGroup[];
  byTag: StatGroup[];
  byLanguage: StatGroup[];
  byWeekday: StatGroup[];
  top: PostStat[];
  bottom: PostStat[];
  followers: FollowerGrowth[];
  income: number;
  expense: number;
  /** Do high-scored ideas really get more views? */
  scoreCheck: { high: StatGroup; low: StatGroup };
};

export type Insight = { tone: "good" | "bad" | "info" | "todo"; text: string };

export const GOAL_METRICS = {
  followers: "Total followers",
  "views-30d": "Views on posts from the last 30 days",
  "posts-7d": "Posts in the last 7 days",
  "income-month": "Income this month (₹)",
  "brands-won": "Brands won",
} as const;
export type GoalMetric = keyof typeof GOAL_METRICS;

export type GoalProgress = {
  id: number;
  goal: string;
  metric: GoalMetric;
  target: number;
  current: number;
  pct: number;
};

export type Pipeline = { open: number; openValue: number; won: number; wonValue: number; followUpsDue: number };

export type AnalyticsReport = {
  days: number;
  current: PeriodStats;
  previous: PeriodStats;
  insights: Insight[];
  goals: GoalProgress[];
  pipeline: Pipeline;
  /** Posted drafts without any numbers yet (to fill in). */
  missing: PostStat[];
};

export type AiTaskKind =
  | "review"
  | "pitch"
  | "ad-script"
  | "ad-plan"
  | "ad-scene"
  | "post-plan"
  | "repurpose"
  | "chat"
  | "drafts"
  | "replies"
  | "trend-brief"
  | "voice-learn"
  | "hooks"
  | "next-content";
export type AiTaskStatus = "queued" | "running" | "waiting" | "done" | "failed";
/** One-off AI work (weekly review, brand pitch). Waits for a pasted reply in copy-paste mode. */
export type AiTask = {
  id: number;
  kind: AiTaskKind;
  refId: number;
  status: AiTaskStatus;
  prompt: string | null;
  output: string | null;
  error: string | null;
  provider: string | null;
  created: string;
  finished: string | null;
};

export type ReviewResult = {
  summary: string;
  wins: string[];
  problems: string[];
  lessons: string[];
  keep: string[];
  change: string[];
  stop: string[];
  ideas: { text: string; language?: string; why?: string }[];
};

export type Action = { id: number; reviewId: number | null; text: string; why: string | null; done: number };

export type Review = {
  id: number;
  start: string;
  end: string;
  stats: PeriodStats;
  insights: Insight[];
  summary: string | null;
  result: ReviewResult | null;
  created: string;
  task: AiTask | null;
  actions: Action[];
};

export type WeeklySettings = { enabled: boolean; day: number; time: string; lastRun: string | null };

export const BRAND_STAGES = ["lead", "pitched", "sample sent", "negotiating", "won", "lost"] as const;
export type BrandStage = (typeof BRAND_STAGES)[number];

export type Brand = {
  id: number;
  name: string;
  contact: string | null;
  email: string | null;
  website: string | null;
  category: string | null;
  stage: string | null;
  value: number | null;
  followUp: string | null;
  lastContact: string | null;
  notes: string | null;
  created: string;
};

export const BRAND_EVENT_KINDS = [
  "note",
  "email",
  "call",
  "meeting",
  "pitch",
  "sample",
  "deliverable",
  "payment",
] as const;
export type BrandEvent = { id: number; brandId: number; date: string; kind: string; text: string; created: string };

export type SampleAd = { title: string; hook: string; scenes: { narration: string; visual: string }[] };

export const PITCH_STATUSES = ["generating", "draft", "sent", "replied", "won", "lost"] as const;
export type Pitch = {
  id: number;
  brandId: number;
  brief: string | null;
  subject: string | null;
  email: string | null;
  dm: string | null;
  sampleAd: SampleAd | null;
  status: (typeof PITCH_STATUSES)[number];
  sent: string | null;
  scriptId: number | null;
  created: string;
  task: AiTask | null;
};

export type BrandDetail = Brand & {
  events: BrandEvent[];
  pitches: Pitch[];
  payments: { id: number; date: string; item: string; amount: number }[];
  received: number;
};

/** Paid voice / image services: off unless ALLOW_PAID_MEDIA=yes and a key is set. */
export type PaidMediaStatus = {
  allowed: boolean;
  voice: { ready: boolean; service: string; reason?: string; monthChars: number; monthLimit: number | null };
  image: { ready: boolean; service: string; reason?: string; monthImages: number; monthLimit: number | null };
  /** Phase 6: ChatGPT Images through the OpenAI API (shares IMAGE_MONTHLY_LIMIT with Gemini). */
  openaiImage: { ready: boolean; service: string; reason?: string; monthImages: number; monthLimit: number | null };
  /** Phase 6: Kling image-to-video clips. */
  kling: { ready: boolean; service: string; reason?: string; monthClips: number; monthLimit: number | null };
};

// ---- Phase 5: publishing ----

export const CONNECTION_PLATFORMS = ["youtube", "meta", "linkedin"] as const;
export type ConnectionPlatform = (typeof CONNECTION_PLATFORMS)[number];

export type ConnectionSettings = {
  /** Publish approved posts by themselves at their scheduled time. Off by default. */
  autoPublish: boolean;
  /** YouTube only: privacy for new uploads. */
  privacy: "private" | "unlisted" | "public";
};

/** A connected account as the app shows it. Tokens never leave the server. */
export type Connection = {
  platform: ConnectionPlatform;
  connected: boolean;
  name: string | null;
  status: "ok" | "error" | null;
  error: string | null;
  settings: ConnectionSettings;
  /** Whether the .env has what this connection needs (client id etc.). */
  ready: boolean;
  hint: string;
};

/** Where a draft can go automatically. "intent" = open the site with the text filled in (free, you press Post). */
export type PublishTarget = "youtube" | "instagram" | "facebook" | "linkedin" | "x-intent";

export type Publication = {
  id: number;
  draftId: number;
  target: PublishTarget;
  status: "queued" | "publishing" | "published" | "failed";
  source: "manual" | "auto";
  remoteId: string | null;
  url: string | null;
  error: string | null;
  created: string;
  finished: string | null;
};

/** A draft in the publishing queue with everything the Publish page needs. */
export type QueueItem = {
  draftId: number;
  platform: string;
  title: string;
  body: string;
  idea: string;
  status: DraftStatus;
  date: string | null;
  time: string | null;
  target: PublishTarget | null;
  /** Video or image that will be posted, and whether it was picked automatically. */
  media: { id: number; name: string | null; kind: AssetKind; auto: boolean } | null;
  needsMedia: boolean;
  problem: string | null;
  publication: Publication | null;
  url: string | null;
};

export type PublishStatus = {
  allowed: boolean;
  connections: Connection[];
};

/** Average views by weekday (0 = Sunday) and hour posted, local time. */
export type BestTimes = {
  days: number;
  /** Posts with numbers that were counted. */
  measured: number;
  cells: { weekday: number; hour: number; posts: number; avgViews: number }[];
  byDay: { weekday: number; posts: number; avgViews: number | null }[];
  /** Set once at least two weekdays have numbers. */
  bestDay: number | null;
  bestSlot: { weekday: number; hour: number } | null;
};

// ---- Phase 6: ad video maker ----

export type AdBrief = {
  product: string;
  idea: string;
  offer: string;
  audience: string;
  cta: string;
  seconds: 15 | 30 | 45 | 60;
  format: AdFormat;
  style: string;
  language: "English" | "Hindi" | "Hinglish";
  tone: string;
};

export type ReviewState = "todo" | "approved" | "rejected";

export type AdScene = {
  narration: string;
  /** Short text shown on screen (optional). */
  onScreen: string;
  seconds: number;
  shot: Shot;
  image: number | null;
  imageState: ReviewState;
  clip: number | null;
  clipState: ReviewState;
  /** Your note for the next rework of this scene. */
  note: string;
};

export type AdScript = { title: string; hook: string; lines: string[]; cta: string; why: string };

export type AdExtras = {
  music: string;
  thumbnail: string;
  captions: Record<string, string>;
  hashtags: string[];
  adCopy: { headline: string; primary: string }[];
};

export type AdStage = "script" | "plan" | "assets";

export type AdProject = {
  id: number;
  title: string;
  brief: AdBrief;
  tools: ToolChoice;
  stage: AdStage;
  script: AdScript | null;
  scriptApproved: boolean;
  style: Style;
  scenes: AdScene[];
  extras: AdExtras | null;
  /** The video script this ad renders through (voice-over, music, MP4). */
  scriptId: number | null;
  /** Phase 7: the cast member (character) kept consistent in every prompt. */
  characterId: number | null;
  created: string;
  updated: string;
  /** The open AI step, if any (copy-paste prompt or running). */
  task: AiTask | null;
};

export type ClipJob = {
  id: number;
  adId: number;
  scene: number;
  status: "queued" | "running" | "done" | "failed";
  remoteId: string | null;
  error: string | null;
};

// ---- Phase 7 ----

/** A character or product kept the same across images and clips. */
export type Character = {
  id: number;
  name: string;
  kind: "character" | "product";
  /** Fixed wording repeated in every prompt. */
  description: string;
  /** Library image ids used as reference pictures. */
  refs: number[];
  /** A public link to one reference image (for tools such as Midjourney that need a URL). */
  refUrl: string | null;
  notes: string | null;
  created: string;
};

export type PostKind = "carousel" | "single" | "thread" | "story";
export type PostBrief = {
  topic: string;
  kind: PostKind;
  slides: number;
  platforms: string[];
  language: "English" | "Hindi" | "Hinglish";
  tone: string;
  audience: string;
  cta: string;
  format: "4:5" | "1:1" | "9:16";
};
export type PostSlide = {
  heading: string;
  text: string;
  shot: Shot;
  image: number | null;
  imageState: ReviewState;
  /** Finished slide picture with the text on it (made on this computer). */
  rendered: number | null;
};
export type PostPlan = {
  hook: string;
  captions: Record<string, string>;
  hashtags: string[];
  thread: string[];
  altText: string;
};
export type PostProject = {
  id: number;
  title: string;
  brief: PostBrief;
  tools: ToolChoice;
  characterId: number | null;
  plan: PostPlan | null;
  slides: PostSlide[];
  ideaId: number | null;
  created: string;
  updated: string;
  task: AiTask | null;
};

export type RepurposeTarget =
  "short" | "reel" | "linkedin" | "xthread" | "carousel" | "newsletter" | "facebook" | "podcast";
export type RepurposeSource = {
  kind: "text" | "draft" | "ad" | "script" | "post";
  id?: number;
  text?: string;
  title?: string;
};
export type RepurposeResult = {
  items: { target: RepurposeTarget; platform: string; title: string; body: string }[];
  clips: { start: string; end: string; title: string; why: string }[];
};
export type Repurpose = {
  id: number;
  source: RepurposeSource;
  targets: RepurposeTarget[];
  language: string;
  result: RepurposeResult | null;
  ideaId: number | null;
  created: string;
  task: AiTask | null;
};

export type WorkflowTrigger =
  | { type: "manual" }
  | { type: "daily"; time: string }
  | { type: "weekly"; day: number; time: string }
  | { type: "idea-added" };
export type WorkflowStepType =
  | "pick-idea"
  | "new-idea"
  | "write-drafts"
  | "agent-team"
  | "make-ad"
  | "make-post"
  | "repurpose"
  | "schedule"
  | "approve"
  | "note";
export type WorkflowStep = { type: WorkflowStepType; options: Record<string, string | number | boolean> };
export type Workflow = {
  id: number;
  name: string;
  enabled: boolean;
  trigger: WorkflowTrigger;
  steps: WorkflowStep[];
  lastRun: string | null;
  created: string;
};
export type WorkflowRun = {
  id: number;
  workflowId: number;
  status: "queued" | "running" | "waiting" | "done" | "failed";
  step: number;
  ctx: Record<string, unknown>;
  log: { at: string; text: string }[];
  waitKind: string | null;
  waitId: number | null;
  error: string | null;
  source: string;
  created: string;
  finished: string | null;
};

export type ChatAction = {
  tool: string;
  args: Record<string, unknown>;
  /** What the assistant says this will do. */
  label: string;
  state: "proposed" | "done" | "failed" | "skipped";
  result?: string;
  link?: string;
};
export type ChatMessage = {
  id: number;
  role: "user" | "assistant" | "result";
  text: string;
  actions: ChatAction[];
  taskId: number | null;
  created: string;
};

export type FlowNode = { id: string; label: string; count: number; needsYou: number; failed: number; page: string };
export type FlowItem = {
  kind: string;
  id: number;
  title: string;
  stage: string;
  state: "ok" | "you" | "failed" | "working";
  page: string;
  updated: string | null;
};
export type FlowData = { lanes: { title: string; nodes: FlowNode[] }[]; items: FlowItem[] };

// ---- Phase 8: inbox, trends, voices + hook lab, personal, notifications ----

export type CommentFlag = "brand" | "question" | "praise" | "negative" | "spam" | null;
export type Comment = {
  id: number;
  platform: string;
  externalId: string | null;
  draftId: number | null;
  postRef: string | null;
  author: string;
  text: string;
  published: string | null;
  status: "new" | "replied" | "ignored";
  flag: CommentFlag;
  reply: string | null;
  replyState: "none" | "suggested" | "approved" | "sent" | "failed";
  replyError: string | null;
  brandId: number | null;
  created: string;
  /** Title of the post it belongs to, when known. */
  post?: string | null;
};

export type TrendSourceKind = "google-trends" | "reddit" | "youtube-channel" | "rss";
export type TrendSource = {
  id: number;
  kind: TrendSourceKind;
  name: string;
  value: string;
  niche: string;
  enabled: boolean;
  lastFetched: string | null;
  error: string | null;
};
export type Trend = {
  id: number;
  sourceId: number;
  source: string;
  kind: TrendSourceKind;
  title: string;
  url: string;
  published: string | null;
  views: number | null;
  /** Views per day since it was published (competitor videos). */
  perDay: number | null;
  score: number;
  niche: string | null;
  status: "new" | "saved" | "dismissed";
  ideaId: number | null;
};
export type TrendBrief = {
  id: number;
  summary: string | null;
  ideas: { text: string; why: string }[];
  created: string;
  task: AiTask | null;
};

export type VoiceLearned = { rules: string[]; hooks: string[]; avoid: string[] };
export type Voice = {
  id: number;
  name: string;
  niche: string;
  language: string;
  tone: string;
  audience: string;
  dos: string;
  donts: string;
  /** Comma separated words that mark an idea or trend as this channel's (e.g. "ghost, haunted, bhoot"). */
  keywords: string;
  learned: VoiceLearned;
  learnedAt: string | null;
  created: string;
  stats?: { approved: number; rejected: number; posted: number; sinceLearn: number };
  task?: AiTask | null;
};
export type HookVariant = {
  text: string;
  thumb: string;
  why: string;
  score: number | null;
  thumbAsset: number | null;
  views: number | null;
  ctr: number | null;
};
export type HookTest = {
  id: number;
  ideaId: number | null;
  voiceId: number | null;
  topic: string;
  variants: HookVariant[];
  winner: number | null;
  status: "draft" | "running" | "done";
  created: string;
  task: AiTask | null;
};

export type PersonalTask = {
  id: number;
  title: string;
  notes: string | null;
  list: string;
  due: string | null;
  time: string | null;
  repeat: "none" | "daily" | "weekly" | "monthly";
  priority: number;
  done: boolean;
  doneAt: string | null;
  created: string;
};
export type Habit = {
  id: number;
  name: string;
  perWeek: number;
  archived: boolean;
  week: string[];
  streak: number;
  doneToday: boolean;
};
export type Note = { id: number; title: string; body: string; pinned: boolean; updated: string };
export type Bill = {
  id: number;
  name: string;
  amount: number;
  dueDay: number;
  category: string | null;
  autopay: boolean;
  paidMonth: string | null;
  /** Next due date (YYYY-MM-DD) and whether this month's is paid. */
  nextDue: string;
  paid: boolean;
};
export type Expense = {
  id: number;
  date: string;
  amount: number;
  kind: "income" | "expense";
  category: string;
  note: string | null;
};
export type MyDay = {
  date: string;
  tasks: PersonalTask[];
  overdue: PersonalTask[];
  habits: Habit[];
  bills: Bill[];
  content: { label: string; count: number; page: string }[];
};

export type AppNotification = {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  created: string;
};
export type Device = { id: number; name: string; lastSeen: string | null; created: string };
export type PhoneStatus = {
  lan: { enabled: boolean; url: string | null; https: boolean; reason: string | null };
  devices: Device[];
  push: { publicKey: string; subscriptions: number };
  pairing: { code: string; expires: string } | null;
};

// ---- Phase 9: login, security, backups, background, growth ----

export type AuthStatus = {
  setup: boolean;
  signedIn: boolean;
  locked: boolean;
  username: string | null;
  twoStep: boolean;
  recoveryLeft: number;
  passwordAgeDays: number | null;
};
export type AuthSession = {
  id: number;
  current: boolean;
  device: string;
  ip: string | null;
  created: string;
  lastSeen: string;
  remember: boolean;
};
export type SecurityEvent = { id: number; event: string; detail: string | null; ip: string | null; at: string };
export type KeyStatus = { name: string; purpose: string; group: "app" | "ai" | "media" | "accounts"; set: boolean };
export type SecurityOverview = {
  checks: { ok: boolean; title: string; fix: string; level: "warn" | "info" }[];
  keys: KeyStatus[];
  flags: { name: string; on: boolean; label: string }[];
  connections: { platform: string; name: string | null; status: string; updated: string | null; encrypted: boolean }[];
  sessions: number;
  devices: number;
  keyInFile: boolean;
  lastBackup: string | null;
};

export type BackupSettings = {
  folder: string;
  schedule: "off" | "daily" | "weekly";
  hour: number;
  keep: number;
  encrypt: boolean;
  hasPassword: boolean;
};
export type BackupFile = {
  name: string;
  size: number;
  created: string;
  encrypted: boolean;
  kind: "manual" | "auto" | "before-restore";
};
export type BackupInfo = {
  folder: string;
  files: BackupFile[];
  settings: BackupSettings;
  lastAuto: string | null;
  keyInFile: boolean;
};
export type BackupPreview = {
  id: string;
  manifest: {
    app: string;
    format: number;
    schema: number;
    created: string;
    kind: string;
    encrypted: boolean;
    includesKey: boolean;
    files: number;
    counts: Record<string, number>;
  };
};
export type SystemStatus = {
  mode: "background" | "dev";
  started: string;
  pid: number;
  node: string;
  port: number;
  platform: string;
  autostart: boolean;
  autostartPath: string;
  built: string | null;
  dbBytes: number;
  assetBytes: number;
  log: string[];
};

export type GrowthPlatform = "youtube" | "instagram" | "facebook" | "linkedin";
export type PastPost = {
  id: number;
  platform: GrowthPlatform;
  externalId: string;
  title: string | null;
  caption: string | null;
  url: string | null;
  format: string;
  published: string | null;
  durationSec: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  reach: number | null;
  avgViewPct: number | null;
  subsGained: number | null;
  source: string;
  imported: string;
  updated: string;
};
export type GrowthSegment = {
  group: string;
  key: string;
  posts: number;
  medianViews: number;
  lift: number | null;
  engagement: number | null;
};
export type GrowthRun = {
  id: number;
  platform: string | null;
  summary: string | null;
  ideas: { text: string; why: string; format: string; hook: string; channel: string }[];
  created: string;
  task: AiTask | null;
};
export type GrowthReport = {
  platform: GrowthPlatform | null;
  total: number;
  measured: number;
  medianViews: number;
  byPlatform: { platform: GrowthPlatform; posts: number }[];
  timeline: { month: string; posts: number; medianViews: number }[];
  trend: number | null;
  perWeek: number | null;
  segments: Record<string, GrowthSegment[]>;
  winningWords: { word: string; top: number; bottom: number }[];
  top: PastPost[];
  weak: PastPost[];
  tips: string[];
  run: GrowthRun | null;
};
