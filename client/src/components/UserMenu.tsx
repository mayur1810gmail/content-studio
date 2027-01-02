import { useEffect, useRef, useState } from "react";
import { HardDrive, Lock, LogOut, ShieldCheck } from "lucide-react";
import type { AuthStatus } from "../../../shared/types.ts";
import { lockNow, signOut } from "./AuthGate.tsx";

/** The round initial in the top bar: who's signed in, lock, sign out. */
export function UserMenu({ go }: { go: (page: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then(
        (s: AuthStatus) => setName(s.username ?? ""),
        () => {},
      );
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", close);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("pointerdown", close);
      removeEventListener("keydown", esc);
    };
  }, [open]);
  const pick = (f: () => void) => () => {
    setOpen(false);
    f();
  };
  return (
    <div className="user-menu" ref={ref}>
      <button aria-label="Account menu" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        {(name[0] ?? "?").toUpperCase()}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="who">
            Signed in as <b>{name}</b>
          </div>
          <button role="menuitem" onClick={pick(() => go("Security"))}>
            <ShieldCheck size={15} aria-hidden="true" /> Security
          </button>
          <button role="menuitem" onClick={pick(() => go("System"))}>
            <HardDrive size={15} aria-hidden="true" /> Backups &amp; system
          </button>
          <button role="menuitem" onClick={pick(lockNow)}>
            <Lock size={15} aria-hidden="true" /> Lock
          </button>
          <button role="menuitem" onClick={pick(signOut)}>
            <LogOut size={15} aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
