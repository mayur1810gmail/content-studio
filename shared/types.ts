export type Idea = { id: number; text: string; language: string; format: string; created: string };
export type Draft = { id: number; ideaId: number; platform: string; title: string; body: string; status: "draft" | "approved" | "posted" };
