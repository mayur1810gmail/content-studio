import { TOOLS, getTool, type ToolChoice, type ToolKind } from "../../../shared/tools.ts";

const KINDS: { kind: ToolKind; label: string }[] = [
  { kind: "text", label: "Script & prompts" },
  { kind: "image", label: "Images" },
  { kind: "video", label: "Video clips" },
  { kind: "voice", label: "Voice-over" },
  { kind: "music", label: "Music" },
];

type Props = {
  value: ToolChoice;
  onChange: (next: ToolChoice) => void;
  /** Only show some kinds. */
  kinds?: ToolKind[];
  compact?: boolean;
};

/**
 * Pick the app for each job. Switching a tool only changes how prompts are
 * written (and which in-app button shows): no AI call, no cost.
 */
export function ToolPicker({ value, onChange, kinds, compact }: Props) {
  return (
    <div className={compact ? "tools compact" : "tools"}>
      {KINDS.filter((k) => !kinds || kinds.includes(k.kind)).map(({ kind, label }) => {
        const t = getTool(value[kind], kind);
        return (
          <label key={kind} className="tool">
            <span className="tool-kind">{label}</span>
            <select value={t.id} onChange={(e) => onChange({ ...value, [kind]: e.target.value })}>
              {TOOLS.filter((x) => x.kind === kind).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                  {x.inApp && x.paid ? " · in app (paid, locked)" : x.inApp ? " · in app" : ""}
                </option>
              ))}
            </select>
            {!compact && <small className="mut">{t.note}</small>}
          </label>
        );
      })}
    </div>
  );
}
