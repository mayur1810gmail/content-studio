import { DRAFT_STATUSES, type DraftListItem } from "../../../shared/types.ts";
import { Icon } from "./Icon.tsx";

type Props = {
  draft: DraftListItem;
  onStatus: (status: string) => void;
  onDate: (date: string) => void;
  /** When given, a time field is shown next to the date. */
  onTime?: (time: string) => void;
};

/** Compact draft row used by Overview, Pipeline and Calendar. */
export function DraftCard({ draft, onStatus, onDate, onTime }: Props) {
  return (
    <div className={`item draft-row s-${draft.status}`}>
      <div className="draft-row-head">
        <i className="badge sm">
          <Icon name={draft.platform} size={15} />
        </i>
        <div className="grow-min">
          <b className="one-line">{draft.idea}</b>
          <small className="mut">{draft.platform}</small>
        </div>
      </div>
      <div className="draft-row-fields">
        <select aria-label="Status" value={draft.status} onChange={(e) => onStatus(e.target.value)}>
          {DRAFT_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Publish date"
          value={draft.date ?? ""}
          onChange={(e) => onDate(e.target.value)}
        />
        {onTime && (
          <input
            type="time"
            aria-label="Publish time"
            value={draft.time ?? ""}
            disabled={!draft.date}
            onChange={(e) => onTime(e.target.value)}
          />
        )}
      </div>
    </div>
  );
}
