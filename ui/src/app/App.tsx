import { useEffect, useState, type ReactNode } from "react";
import { useApi } from "../api/client";
import { ThemeSettingsPanel } from "../theme";
import { CompanyPage } from "../features/companies/CompanyPage";
import { CompanyList } from "../features/companies/CompanyList";
import { LookupPanel } from "../features/lookup/LookupPanel";
import { NetworkView } from "../features/network/NetworkView";
import { RecheckView } from "../features/recheck/RecheckView";

type View =
  | { name: "companies" }
  | { name: "company"; number: string }
  | { name: "network"; focus?: string }
  | { name: "lookup" }
  | { name: "recheck" };

// Companies opened "in a tab" stay in a strip across the top until closed (kept between visits).
interface Pinned {
  number: string;
  name: string;
}
const PIN_KEY = "informant.pinned";
const NAV_KEY = "informant.nav.collapsed";
const loadPinned = (): Pinned[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// Internal navigation is plain state (no router): the module must not take over the hub's URL.
export function App() {
  const [view, setView] = useState<View>({ name: "companies" });
  const [selected, setSelected] = useState<string | null>(null);
  const [pinned, setPinned] = useState<Pinned[]>(loadPinned);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(NAV_KEY) === "1");
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => localStorage.setItem(NAV_KEY, collapsed ? "1" : "0"), [collapsed]);
  const running = useRunningLookups();
  useEffect(() => localStorage.setItem(PIN_KEY, JSON.stringify(pinned)), [pinned]);

  const pin = (number: string, name: string) =>
    setPinned((xs) => (xs.some((x) => x.number === number) ? xs : [...xs, { number, name }]));
  const unpin = (number: string) => {
    setPinned((xs) => xs.filter((x) => x.number !== number));
    if (view.name === "company" && view.number === number) setView({ name: "companies" });
  };
  const current = view.name === "company" ? view.number : null;

  const open = (number: string) => {
    setSelected(number);
    setView({ name: "company", number });
  };
  const tab = view.name === "company" ? "companies" : view.name;

  return (
    <div className={`inf-shell ${collapsed ? "collapsed" : ""}`}>
      <nav className="inf-nav" aria-label="Main">
        <div className="inf-brand">
          <span className="inf-logo" aria-hidden>
            {Icon.logo}
          </span>
          <span className="inf-nav-label">The Informant</span>
        </div>
        <NavItem
          icon={Icon.companies}
          label="Companies"
          on={tab === "companies"}
          onClick={() => setView({ name: "companies" })}
        />
        <NavItem
          icon={Icon.network}
          label="Network"
          on={tab === "network"}
          onClick={() => setView({ name: "network", focus: selected ? `ch:${selected}` : undefined })}
        />
        <div className="inf-nav-sep" />
        <NavItem
          icon={Icon.search}
          label="New lookup"
          on={tab === "lookup"}
          onClick={() => setView({ name: "lookup" })}
        />
        <NavItem
          icon={Icon.refresh}
          label="Recheck"
          on={tab === "recheck"}
          onClick={() => setView({ name: "recheck" })}
          badge={
            running > 0 ? (
              <span className="inf-count inf-pulse" title={`${running} lookup(s) queued or running`}>
                {running}
              </span>
            ) : null
          }
        />
        <span className="inf-grow" />
        <NavItem icon={Icon.settings} label="Appearance" on={settingsOpen} onClick={() => setSettingsOpen(true)} />
        <NavItem
          icon={collapsed ? Icon.expand : Icon.collapse}
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          on={false}
          onClick={() => setCollapsed(!collapsed)}
        />
      </nav>
      {settingsOpen && <ThemeSettingsPanel onClose={() => setSettingsOpen(false)} />}
      <main className="inf-main">
        {pinned.length > 0 && (
          <div className="inf-ctabs" role="tablist" aria-label="Open companies">
            {pinned.map((t) => (
              <div key={t.number} className={`inf-ctab ${current === t.number ? "on" : ""}`}>
                <button
                  role="tab"
                  aria-selected={current === t.number}
                  className="inf-ctab-open"
                  onClick={() => open(t.number)}
                  title={`${t.name} (${t.number})`}
                >
                  <span className="inf-ctab-name">{t.name}</span>
                </button>
                <button className="inf-ctab-close" onClick={() => unpin(t.number)} aria-label={`Close ${t.name}`}>
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {view.name === "companies" && <CompanyList onOpen={open} />}
        {view.name === "company" && (
          <CompanyPage
            key={view.number}
            number={view.number}
            onOpen={open}
            onPin={pin}
            pinned={pinned.some((x) => x.number === view.number)}
            onRecheck={() => setView({ name: "recheck" })}
            onNetwork={() => setView({ name: "network", focus: `ch:${view.number}` })}
          />
        )}
        {view.name === "network" && <NetworkView focus={view.focus} onOpenCompany={open} />}
        {view.name === "lookup" && <LookupPanel onOpen={open} />}
        {view.name === "recheck" && <RecheckView onOpen={open} />}
      </main>
    </div>
  );
}

function NavItem({
  icon,
  label,
  on,
  onClick,
  badge,
}: {
  icon: ReactNode;
  label: string;
  on: boolean;
  onClick: () => void;
  badge?: ReactNode;
}) {
  return (
    <button
      className={`inf-nav-item ${on ? "on" : ""}`}
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      title={label}
    >
      <span className="inf-nav-icon" aria-hidden>
        {icon}
      </span>
      <span className="inf-grow inf-nav-label">{label}</span>
      {badge}
    </button>
  );
}

const svg = (d: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {d}
  </svg>
);
const Icon = {
  logo: svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="6" r="2" />
      <circle cx="12" cy="20" r="2" />
      <path d="M7 7l3 3M17 7l-3 3M12 15v3" />
    </>,
  ),
  companies: svg(
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1" />
    </>,
  ),
  network: svg(
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="9" cy="18" r="2.5" />
      <path d="M8.3 7.2l7.4.6M7 8.3l1.4 7.3M16.6 10l-5.8 6.3" />
    </>,
  ),
  search: svg(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.3-4.3" />
    </>,
  ),
  settings: svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
  ),
  collapse: svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 10l-2 2 2 2" />
    </>,
  ),
  expand: svg(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13 10l2 2-2 2" />
    </>,
  ),
  refresh: svg(
    <>
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" />
      <path d="M20 20v-4h-4" />
    </>,
  ),
};

/** Count of queued/running lookups, polled so the nav shows activity from any view. */
function useRunningLookups() {
  const api = useApi();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const tick = () =>
      api.lookups().then(
        (r) => live && setN(r.lookups.filter((j) => j.status === "running" || j.status === "queued").length),
        () => {},
      );
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [api]);
  return n;
}
