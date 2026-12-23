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
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    <div className="inf-shell">
      <nav className="inf-nav" aria-label="Main">
        <NavItem label="Companies" on={tab === "companies"} onClick={() => setView({ name: "companies" })} />
        <NavItem
          label="Network"
          on={tab === "network"}
          onClick={() => setView({ name: "network", focus: selected ? `ch:${selected}` : undefined })}
        />
        <NavItem label="New lookup" on={tab === "lookup"} onClick={() => setView({ name: "lookup" })} />
        <NavItem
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
        <NavItem label="Appearance" on={settingsOpen} onClick={() => setSettingsOpen(true)} />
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
  label,
  on,
  onClick,
  badge,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  badge?: ReactNode;
}) {
  return (
    <button className={`inf-nav-item ${on ? "on" : ""}`} onClick={onClick} aria-current={on ? "page" : undefined}>
      {label}
      {badge}
    </button>
  );
}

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
