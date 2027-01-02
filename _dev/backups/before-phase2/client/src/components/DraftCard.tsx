import { DRAFT_STATUSES, type DraftListItem } from "../../../shared/types.ts";
import { Icon } from "./Icon.tsx";

type Props = {
  draft: DraftListItem;
  onStatus: (status: string) => void;
  onDate: (date: string) => void;
};

/** Compact draft row used by Overview, Pipeline and Calendar. */
export function DraftCard({ draft, onStatus, onDate }: Props) {
  return (
    <div className="item">
      <b className="label">
        <Icon name={draft.platform} />
        {draft.platform}
      </b>
      <span className="mut">{draft.idea}</span>
      <select aria-label="Status" value={draft.status} onChange={(e) => onStatus(e.target.value)}>
        {DRAFT_STATUSES.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <input type="date" aria-label="Publish date" value={draft.date ?? ""} onChange={(e) => onDate(e.target.value)} />
    </div>
  );
}
