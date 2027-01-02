import { useEffect, useState } from "react";
import type { DraftListItem } from "../../shared/types.ts";
import { Icon } from "./components/Icon.tsx";
import { api, useList } from "./lib/api.ts";
import { Automation } from "./pages/Automation.tsx";
import { Analytics } from "./pages/Analytics.tsx";
import { Brands } from "./pages/Brands.tsx";
import { Calendar, Overview, Pipeline } from "./pages/DraftPages.tsx";
import { Ideas } from "./pages/Ideas.tsx";
import { Library } from "./pages/Library.tsx";
import { RECORD_PAGES, RecordsPage } from "./pages/RecordsPage.tsx";
import Studio from "./pages/Studio.tsx";
import { Review } from "./pages/Review.tsx";
import { Today } from "./pages/Today.tsx";
import Videos from "./pages/Videos.tsx";

const PAGES = [
  "Today",
  "Overview",
  "Ideas",
  "Studio",
  "Videos",
  "Library",
  "Pipeline",
  "Calendar",
  "Analytics",
  "Review",
  "Accounts",
  "Brands",
  "Money",
  "Goals",
  "Automation",
];

export function App() {
  const [page, setPage] = useState("Today");
  const drafts = useList<DraftListItem>("/drafts");
  const money = useList<{ kind: string; amount: number }>("/transactions");
  const [error, setError] = useState("");

  // Refresh shared lists whenever the page changes (Studio may have added drafts).
  useEffect(() => {
    drafts.reload();
    money.reload();
  }, [page]);

  const act = async (path: string, method: string, data?: object) => {
    try {
      await api(path, method, data);
      await drafts.reload();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const net = money.rows.reduce((n, t) => n + (t.kind === "income" ? t.amount : -t.amount), 0);
  const shown = error || drafts.error;

  return (
    <div className="shell">
      <nav>
        <strong>Content OS</strong>
        {PAGES.map((p) => (
          <button key={p} aria-current={p === page} onClick={() => setPage(p)}>
            <Icon name={p} />
            {p}
          </button>
        ))}
      </nav>
      <div className="content">
        <h1 className="title">{page}</h1>
        {shown && <p role="alert">{shown}</p>}
        {/* Studio stays mounted so a half-typed idea survives switching pages. */}
        <div hidden={page !== "Studio"}>
          <Studio />
        </div>
        {page === "Videos" && <Videos />}
        {page === "Today" && <Today drafts={drafts.rows} act={act} go={setPage} />}
        {page === "Ideas" && <Ideas go={setPage} />}
        {page === "Automation" && <Automation />}
        {page === "Library" && <Library />}
        {page === "Overview" && <Overview drafts={drafts.rows} act={act} net={net} />}
        {page === "Pipeline" && <Pipeline drafts={drafts.rows} act={act} />}
        {page === "Calendar" && <Calendar drafts={drafts.rows} act={act} />}
        {page === "Analytics" && <Analytics />}
        {page === "Review" && <Review go={setPage} />}
        {page === "Brands" && <Brands go={setPage} />}
        {page in RECORD_PAGES && <RecordsPage key={page} name={page} />}
      </div>
    </div>
  );
}
