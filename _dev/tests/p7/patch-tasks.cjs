const fs = require("fs");
const f = "server/agents/tasks.ts";
let s = fs.readFileSync(f, "utf8");
s = s.replace(
  'import { applyAdPlan, applyAdScene, applyAdScript } from "../ads.ts";',
  'import { applyAdPlan, applyAdScene, applyAdScript } from "../ads.ts";\nimport { applyChat } from "../assistant.ts";\nimport { parseReply, saveGenerated } from "../drafts.ts";\nimport { applyPostPlan } from "../posts.ts";\nimport { applyRepurpose } from "../repurpose.ts";',
);
s = s.replace(
  '      return applyAdScene(task.refId, metaOf(task).scene ?? -1, reply);\n  }',
  '      return applyAdScene(task.refId, metaOf(task).scene ?? -1, reply);\n    case "post-plan":\n      return applyPostPlan(task.refId, reply);\n    case "repurpose":\n      return applyRepurpose(task.refId, reply);\n    case "chat":\n      return applyChat(task.refId, reply);\n    case "drafts":\n      return saveGenerated(task.refId, parseReply(reply));\n  }',
);
s = s.replace(
  "function finish(task: AiTask, reply: string, provider: string) {",
  "/** Called after any task finishes (workflows use it to carry on at once). */\nconst listeners: (() => void)[] = [];\nexport const onTaskFinished = (fn: () => void) => listeners.push(fn);\n\nfunction finish(task: AiTask, reply: string, provider: string) {",
);
s = s.replace(
  "    ).run(reply, provider, now(), task.id);\n  });\n}",
  "    ).run(reply, provider, now(), task.id);\n  });\n  for (const fn of listeners)\n    try {\n      fn();\n    } catch (e) {\n      console.error(\"Task listener failed:\", (e as Error).message);\n    }\n}",
);
fs.writeFileSync(f, s);
const t = "shared/types.ts";
let u = fs.readFileSync(t, "utf8");
u = u.replace('  | "chat";\nexport type AiTaskStatus', '  | "chat"\n  | "drafts";\nexport type AiTaskStatus');
fs.writeFileSync(t, u);
console.log(s.includes("applyChat(task.refId"), s.includes("listeners) "), u.includes('| "drafts";'));
