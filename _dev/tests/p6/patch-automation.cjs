const fs = require("fs");
const f = "client/src/pages/Automation.tsx";
let s = fs.readFileSync(f, "utf8");
const rep = (a, b) => { if (!s.includes(a)) throw new Error("missing " + a.slice(0, 50)); s = s.replace(a, b); };
rep(`import { api, useList } from "../lib/api.ts";`, `import { DEFAULT_TOOLS, type ToolChoice } from "../../../shared/tools.ts";
import { ToolPicker } from "../components/ToolPicker.tsx";
import { api, useList } from "../lib/api.ts";

type Engine = { name: string; label: string; paid: boolean; blocked: string | null };
type ToolsInfo = { defaults: ToolChoice; aiProvider: string; providers: Engine[] };`);
rep(`  useEffect(() => {
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
  }, []);`, `  const [tools, setTools] = useState<ToolsInfo | null>(null);
  const loadTools = () => api<ToolsInfo>("/tools").then(setTools, () => {});
  useEffect(() => {
    api<PaidMediaStatus>("/media/paid").then(setPaid, () => {});
    loadTools();
  }, []);
  const saveTools = (body: { defaults?: ToolChoice; aiProvider?: string }, done: string) =>
    act(async () => {
      await api("/tools", "PUT", body);
      await loadTools();
    }, done);`);
rep(`          <h2>AI provider</h2>
          <p>
            <b>{provider?.label}</b>{" "}
            {provider?.automatic ? "· runs by itself" : "· you copy requests and paste replies"}
            {provider?.canSearch ? " · can search the web" : ""}
          </p>
          {provider?.blocked && <p className="err">{provider.blocked}</p>}
          <p className="mut">
            Change it with AI_PROVIDER in the .env file, then restart npm run dev. Paid providers (claude-code, api)
            stay locked unless ALLOW_PAID_AI=yes.
          </p>
        </section>`, `          <h2>AI engine</h2>
          <p>
            <b>{provider?.label}</b>{" "}
            {provider?.automatic ? "· runs by itself" : "· you copy requests and paste replies"}
            {provider?.canSearch ? " · can search the web" : ""}
          </p>
          {provider?.blocked && <p className="err">{provider.blocked}</p>}
          {tools && (
            <label>
              Engine for drafts, agents and reviews
              <select
                value={tools.aiProvider}
                onChange={(e) => saveTools({ aiProvider: e.target.value }, "AI engine saved.")}
              >
                <option value="">Follow .env (AI_PROVIDER)</option>
                {tools.providers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.label}
                    {p.name === "manual" ? " (free)" : p.paid ? " (paid)" : ""}
                    {p.blocked ? " · locked" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="mut">
            Paid engines (OpenAI, Claude API, Claude Code) stay locked unless .env says ALLOW_PAID_AI=yes; a locked
            engine falls back to copy and paste, so nothing is spent by accident.
          </p>
        </section>
        {tools && (
          <section>
            <h2>My tools</h2>
            <p className="mut">
              Default apps for new ads (each ad can change them). Prompts are written in each tool's style.
            </p>
            <ToolPicker
              value={tools.defaults ?? DEFAULT_TOOLS}
              onChange={(next) => saveTools({ defaults: next }, "Default tools saved.")}
            />
          </section>
        )}`);
rep(`              <p className="mut">
                Every paid call asks you first and is logged. Set ELEVENLABS_MONTHLY_CHARS and IMAGE_MONTHLY_LIMIT in
                .env to cap spending.
              </p>`, `              <p>
                {paid.openaiImage.service}: {paid.openaiImage.ready ? "ready" : paid.openaiImage.reason}
              </p>
              <p>
                {paid.kling.service}: {paid.kling.ready ? "ready" : paid.kling.reason} · {paid.kling.monthClips} clips
                this month{paid.kling.monthLimit ? \` (limit \${paid.kling.monthLimit})\` : " (no limit set)"}
              </p>
              <p className="mut">
                Every paid call asks you first and is logged. Set ELEVENLABS_MONTHLY_CHARS, IMAGE_MONTHLY_LIMIT and
                KLING_MONTHLY_CLIPS in .env to cap spending.
              </p>`);
rep(`set ALLOW_PAID_MEDIA=yes and the
              keys in .env (see .env.example).`, `set ALLOW_PAID_MEDIA=yes and the
              keys in .env (see .env.example). Covers ElevenLabs, Gemini and OpenAI images, and Kling clips.`);
rep(`          <h2>Paid voice and images</h2>`, `          <h2>Paid voice, images and clips</h2>`);
fs.writeFileSync(f, s);
console.log("ok");
