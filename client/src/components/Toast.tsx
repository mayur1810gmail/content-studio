import { useEffect } from "react";

const BAD = /fail|could not|can't|cannot|must |refused|error|not |missing|expired|locked|denied|invalid/i;

/**
 * A short message floating at the bottom of the screen that hides itself
 * after a few seconds (longer for problems, so there is time to read them).
 */
export function Toast({ msg, onDone }: { msg: string; onDone?: () => void }) {
  const bad = BAD.test(msg);
  useEffect(() => {
    if (!msg || !onDone) return;
    const t = setTimeout(onDone, bad ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  return (
    <div className={`toast${bad ? " bad" : ""}`} role="status" aria-live="polite">
      <span>{msg}</span>
      {onDone && (
        <button className="toast-x" aria-label="Dismiss" onClick={onDone}>
          ×
        </button>
      )}
    </div>
  );
}
