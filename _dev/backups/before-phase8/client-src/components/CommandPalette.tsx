import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Icon } from "./Icon.tsx";

export type Command = { id: string; label: string; hint?: string; icon?: string; run: () => void };

/** Ctrl/⌘ + K: jump to any page or run an action by typing a few letters. */
export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => words.every((w) => `${c.label} ${c.hint ?? ""}`.toLowerCase().includes(w)));
  }, [q, commands]);

  if (!open) return null;
  const pick = (c?: Command) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-label="Search and commands"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((s) => Math.min(list.length - 1, s + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((s) => Math.max(0, s - 1));
          } else if (e.key === "Enter") pick(list[sel]);
        }}
      >
        <label className="palette-input">
          <Search size={16} aria-hidden="true" />
          <input
            ref={input}
            placeholder="Go to a page or do something…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
          />
          <kbd>Esc</kbd>
        </label>
        <ul role="listbox">
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === sel}>
              <button onMouseEnter={() => setSel(i)} onClick={() => pick(c)}>
                {c.icon && <Icon name={c.icon} size={16} />}
                <span>{c.label}</span>
                {c.hint && <span className="mut">{c.hint}</span>}
              </button>
            </li>
          ))}
          {!list.length && <li className="mut empty">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
