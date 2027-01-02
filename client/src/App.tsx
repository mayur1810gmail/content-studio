import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Menu, Moon, MoreHorizontal, PanelLeft, Plus, Search, SunMedium, X } from "lucide-react";
import type { DraftListItem, ProviderInfo } from "../../shared/types.ts";
import { CommandPalette, type Command } from "./components/CommandPalette.tsx";
import { Icon } from "./components/Icon.tsx";
import { Toast } from "./components/Toast.tsx";
import { api, useList } from "./lib/api.ts";
import { Analytics } from "./pages/Analytics.tsx";
import { Automation } from "./pages/Automation.tsx";
import { Brands } from "./pages/Brands.tsx";
import { Calendar } from "./pages/Calendar.tsx";
import { Overview, Pipeline } from "./pages/DraftPages.tsx";
import { Ideas } from "./pages/Ideas.tsx";
import { Library } from "./pages/Library.tsx";
import { Publish } from "./pages/Publish.tsx";
import { RECORD_PAGES, RecordsPage } from "./pages/RecordsPage.tsx";
import { Review } from "./pages/Review.tsx";
import Studio from "./pages/Studio.tsx";
import { Today } from "./pages/Today.tsx";
import Videos from "./pages/Videos.tsx";
import AdMaker from "./pages/AdMaker.tsx";
import Assistant from "./pages/Assistant.tsx";
import Cast from "./pages/Cast.tsx";
import Flow from "./pages/Flow.tsx";
import PostMaker from "./pages/PostMaker.tsx";
import Repurpose from "./pages/Repurpose.tsx";
import Workflows from "./pages/Workflows.tsx";
import HookLab from "./pages/HookLab.tsx";
import Inbox from "./pages/Inbox.tsx";
import Personal from "./pages/Personal.tsx";
import Phone from "./pages/Phone.tsx";
import Trends from "./pages/Trends.tsx";
import Voices from "./pages/Voices.tsx";
import Growth from "./pages/Growth.tsx";
import Security from "./pages/Security.tsx";
import System from "./pages/System.tsx";
import { UserMenu } from "./components/UserMenu.tsx";
import { Bell } from "./components/Bell.tsx";

type NavPage = { label: string; hint: string };
/** Navigation grouped the way the work flows: make → plan and post → learn → admin. */
const GROUPS: { title: string | null; pages: NavPage[] }[] = [
  {
    title: null,
    pages: [
      { label: "Today", hint: "your 30 minutes" },
      { label: "Personal", hint: "tasks, habits, notes, bills" },
      { label: "Inbox", hint: "comments and replies" },
      { label: "Assistant", hint: "ask, then click to do" },
      { label: "Flow", hint: "everything moving, what needs you" },
      { label: "Overview", hint: "totals at a glance" },
    ],
  },
  {
    title: "Create",
    pages: [
      { label: "Ideas", hint: "inbox and scores" },
      { label: "Studio", hint: "drafts for every platform" },
      { label: "Post maker", hint: "carousels, posts, threads" },
      { label: "Ad maker", hint: "brief → scenes → video" },
      { label: "Repurpose", hint: "one piece → every platform" },
      { label: "Videos", hint: "scenes, voice, MP4" },
      { label: "Cast", hint: "consistent characters" },
      { label: "Library", hint: "images, audio, video" },
    ],
  },
  {
    title: "Plan & post",
    pages: [
      { label: "Calendar", hint: "drag to reschedule" },
      { label: "Pipeline", hint: "draft → approved → posted" },
      { label: "Publish", hint: "queue and connected accounts" },
    ],
  },
  {
    title: "Grow",
    pages: [
      { label: "Analytics", hint: "what works, best times" },
      { label: "Growth", hint: "past posts → what to post next" },
      { label: "Review", hint: "weekly lessons" },
      { label: "Trends", hint: "what is hot, competitors" },
      { label: "Voices", hint: "how each channel sounds" },
      { label: "Hook lab", hint: "titles and thumbnails to test" },
      { label: "Brands", hint: "deals and pitches" },
    ],
  },
  {
    title: "Manage",
    pages: [
      { label: "Accounts", hint: "your channels" },
      { label: "Money", hint: "income and spend" },
      { label: "Goals", hint: "targets" },
      { label: "Workflows", hint: "your own automations" },
      { label: "Automation", hint: "AI engine, jobs, schedule" },
    ],
  },
  {
    title: "Settings",
    pages: [
      { label: "Security", hint: "login, accounts, keys, activity" },
      { label: "System", hint: "background running and backups" },
      { label: "Phone", hint: "phone access and notifications" },
    ],
  },
];
const PAGES = GROUPS.flatMap((g) => g.pages.map((p) => p.label));
const MOBILE_TABS = ["Today", "Inbox", "Personal", "Studio"];

const slug = (label: string) => label.toLowerCase().replace(/\s+/g, "-");
const fromHash = () => {
  const s = location.hash.replace(/^#\/?/, "").split("?")[0];
  return PAGES.find((p) => slug(p) === s) ?? "Today";
};

export function App() {
  const [page, setPage] = useState(fromHash);
  const [menu, setMenu] = useState(false); // mobile drawer
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("nav") === "collapsed");
  // Folded menu groups (remembered). The group of the open page always shows.
  const [folded, setFolded] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("navFold") ?? "[]");
    } catch {
      return [];
    }
  });
  const toggleGroup = (t: string) => {
    const next = folded.includes(t) ? folded.filter((x) => x !== t) : [...folded, t];
    setFolded(next);
    localStorage.setItem("navFold", JSON.stringify(next));
  };
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? "dark");
  const [palette, setPalette] = useState(false);
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [msg, setMsg] = useState("");
  const drafts = useList<DraftListItem>("/drafts");
  const money = useList<{ kind: string; amount: number }>("/transactions");

  const go = (label: string) => {
    location.hash = `/${slug(label)}`;
    setMenu(false);
  };

  useEffect(() => {
    const onHash = () => setPage(fromHash());
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setPalette(true);
      }
    };
    addEventListener("hashchange", onHash);
    addEventListener("keydown", onKey);
    api<ProviderInfo>("/provider").then(setProvider, () => {});
    return () => {
      removeEventListener("hashchange", onHash);
      removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem("nav", collapsed ? "collapsed" : "open");
  }, [collapsed]);

  // Refresh shared lists whenever the page changes (Studio may have added drafts).
  useEffect(() => {
    drafts.reload();
    money.reload();
    document.title = `${page} · Content Studio`;
    window.scrollTo(0, 0);
  }, [page]);

  const act = async (path: string, method: string, data?: object) => {
    try {
      await api(path, method, data);
      await drafts.reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const net = money.rows.reduce((n, t) => n + (t.kind === "income" ? t.amount : -t.amount), 0);
  const toApprove = drafts.rows.filter((d) => d.status === "draft").length;

  const commands = useMemo<Command[]>(
    () => [
      ...GROUPS.flatMap((g) =>
        g.pages.map((p) => ({
          id: `go-${p.label}`,
          label: p.label,
          hint: p.hint,
          icon: p.label,
          run: () => go(p.label),
        })),
      ),
      {
        id: "ask",
        label: "Ask the assistant",
        hint: "chat, then click to do",
        icon: "Assistant",
        run: () => go("Assistant"),
      },
      { id: "new-idea", label: "New idea", hint: "add to the inbox", icon: "Ideas", run: () => go("Ideas") },
      {
        id: "add-task",
        label: "Add a task or reminder",
        hint: "personal",
        icon: "Personal",
        run: () => go("Personal"),
      },
      {
        id: "log-spend",
        label: "Log spending",
        hint: "personal money",
        icon: "Money",
        run: () => (sessionStorage.setItem("personalTab", "money"), go("Personal")),
      },
      { id: "reply", label: "Reply to comments", hint: "inbox", icon: "Inbox", run: () => go("Inbox") },
      { id: "write", label: "Write drafts", hint: "turn an idea into posts", icon: "Studio", run: () => go("Studio") },
      { id: "approve", label: "Approve drafts", hint: "publish queue", icon: "Publish", run: () => go("Publish") },
      {
        id: "sync",
        label: "Sync numbers",
        hint: "read views and likes from YouTube and Instagram",
        icon: "Analytics",
        run: () =>
          api<{ updated: number; errors: string[] }>("/publish/sync", "POST").then(
            (r) => setMsg(r.errors[0] ?? `Updated numbers for ${r.updated} post(s).`),
            (e) => setMsg(e.message),
          ),
      },
      {
        id: "theme",
        label: theme === "dark" ? "Light theme" : "Dark theme",
        hint: "switch colours",
        run: () => setTheme(theme === "dark" ? "light" : "dark"),
      },
    ],
    [theme],
  );

  return (
    <div className={`shell${collapsed ? " collapsed" : ""}`}>
      <aside className={`sidebar${menu ? " open" : ""}`} aria-label="Main menu">
        <div className="brand-row">
          <span className="logo" aria-hidden="true">
            CS
          </span>
          <strong>Content Studio</strong>
          <button className="icon-btn only-mobile" aria-label="Close menu" onClick={() => setMenu(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="nav-scroll">
          {GROUPS.map((g) => (
            <div className="nav-group" key={g.title ?? "home"}>
              {g.title && (
                <button
                  className={`nav-title${g.pages.some((p) => p.label === page) ? " here" : ""}`}
                  aria-expanded={!folded.includes(g.title) || g.pages.some((p) => p.label === page)}
                  onClick={() => toggleGroup(g.title!)}
                >
                  {g.title}
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              )}
              {(collapsed || !g.title || !folded.includes(g.title) || g.pages.some((p) => p.label === page)
                ? g.pages
                : []
              ).map((p) => (
                <a
                  key={p.label}
                  href={`#/${slug(p.label)}`}
                  className="nav-item"
                  aria-current={p.label === page ? "page" : undefined}
                  title={collapsed ? p.label : undefined}
                  onClick={() => setMenu(false)}
                >
                  <Icon name={p.label} size={17} />
                  <span>{p.label}</span>
                  {p.label === "Publish" && toApprove > 0 && (
                    <em className="count" title={`${toApprove} draft(s) to approve`}>
                      {toApprove}
                    </em>
                  )}
                </a>
              ))}
            </div>
          ))}
        </div>
        <button
          className="nav-item collapse-btn"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
        >
          <PanelLeft size={17} />
          <span>Collapse</span>
        </button>
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}

      <div className="main-col">
        <header className="topbar">
          <button className="icon-btn only-mobile" aria-label="Open menu" onClick={() => setMenu(true)}>
            <Menu size={20} />
          </button>
          <h1 className="page-title">{page}</h1>
          <button className="search" onClick={() => setPalette(true)} aria-label="Search and commands (Ctrl K)">
            <Search size={15} aria-hidden="true" />
            <span>Search or jump to…</span>
            <kbd>Ctrl K</kbd>
          </button>
          {provider && (
            <button
              className={`pill${provider.blocked ? " warn" : ""}`}
              title={provider.blocked ?? `AI engine: ${provider.label}. Change it in Automation.`}
              onClick={() => go("Automation")}
            >
              <span className="dot" aria-hidden="true" />
              <span className="hide-xs">{provider.automatic ? provider.label : "Copy & paste AI"}</span>
            </button>
          )}
          <Bell go={(link) => (location.hash = `/${link.replace(/^#\/?/, "")}`)} />
          <button
            className="icon-btn"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <SunMedium size={18} /> : <Moon size={18} />}
          </button>
          <button className="main sm hide-xs" onClick={() => go("Ideas")}>
            <Plus size={16} aria-hidden="true" /> Idea
          </button>
          <UserMenu go={go} />
        </header>

        <main className="content">
          {drafts.error && (
            <p role="alert" className="notice bad">
              {drafts.error}
            </p>
          )}
          {/* Studio stays mounted so a half-typed idea survives switching pages. */}
          <div hidden={page !== "Studio"}>
            <Studio />
          </div>
          {page === "Today" && <Today drafts={drafts.rows} act={act} go={go} />}
          {page === "Overview" && <Overview drafts={drafts.rows} act={act} net={net} />}
          {page === "Ideas" && <Ideas go={go} />}
          {page === "Ad maker" && <AdMaker />}
          {page === "Assistant" && <Assistant />}
          {page === "Flow" && <Flow />}
          {page === "Post maker" && <PostMaker />}
          {page === "Repurpose" && <Repurpose />}
          {page === "Cast" && <Cast />}
          {page === "Workflows" && <Workflows />}
          {page === "Videos" && <Videos />}
          {page === "Library" && <Library />}
          {page === "Calendar" && <Calendar drafts={drafts.rows} act={act} />}
          {page === "Pipeline" && <Pipeline drafts={drafts.rows} act={act} />}
          {page === "Publish" && <Publish onChange={drafts.reload} />}
          {page === "Analytics" && <Analytics />}
          {page === "Review" && <Review go={go} />}
          {page === "Brands" && <Brands go={go} />}
          {page === "Automation" && <Automation />}
          {page === "Inbox" && <Inbox go={go} />}
          {page === "Trends" && <Trends go={go} />}
          {page === "Voices" && <Voices />}
          {page === "Hook lab" && <HookLab />}
          {page === "Personal" && <Personal go={go} />}
          {page === "Phone" && <Phone />}
          {page === "Growth" && <Growth go={go} />}
          {page === "Security" && <Security />}
          {page === "System" && <System />}
          {page in RECORD_PAGES && <RecordsPage key={page} name={page} />}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Quick menu">
        {MOBILE_TABS.map((t) => (
          <a key={t} href={`#/${slug(t)}`} aria-current={t === page ? "page" : undefined}>
            <Icon name={t} size={20} />
            <span>{t}</span>
          </a>
        ))}
        <button onClick={() => setMenu(true)} aria-current={!MOBILE_TABS.includes(page) ? "page" : undefined}>
          <MoreHorizontal size={20} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Toast msg={msg} onDone={() => setMsg("")} />
    </div>
  );
}
