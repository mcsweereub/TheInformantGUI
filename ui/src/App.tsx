import { useEffect, useState, type ReactNode } from "react";
import { useApi } from "./api";
import { CompanyCard } from "./views/CompanyCard";
import { CompanyList } from "./views/CompanyList";
import { LookupPanel } from "./views/LookupPanel";
import { NetworkView } from "./views/NetworkView";
import { RecheckView } from "./views/RecheckView";

type View =
  | { name: "companies" }
  | { name: "company"; number: string }
  | { name: "network"; focus?: string }
  | { name: "lookup" }
  | { name: "recheck" };

// Internal navigation is plain state (no router): the module must not take over the hub's URL.
export function App() {
  const [view, setView] = useState<View>({ name: "companies" });
  const [selected, setSelected] = useState<string | null>(null);
  const running = useRunningLookups();

  const open = (number: string) => {
    setSelected(number);
    setView({ name: "company", number });
  };
  const tab = view.name === "company" ? "companies" : view.name;

  return (
    <div className="inf-shell">
      <nav className="inf-nav">
        <div className="inf-brand">
          <span className="inf-logo" aria-hidden>{Icon.logo}</span>
          The Informant
        </div>
        <NavItem icon={Icon.companies} label="Companies" on={tab === "companies"} onClick={() => setView({ name: "companies" })} />
        <NavItem icon={Icon.network} label="Network" on={tab === "network"} onClick={() => setView({ name: "network", focus: selected ? `ch:${selected}` : undefined })} />
        <div className="inf-nav-sep" />
        <NavItem icon={Icon.search} label="New lookup" on={tab === "lookup"} onClick={() => setView({ name: "lookup" })} />
        <NavItem icon={Icon.refresh} label="Recheck" on={tab === "recheck"} onClick={() => setView({ name: "recheck" })}
          badge={running > 0 ? <span className="inf-count inf-pulse" title={`${running} lookup(s) queued or running`}>{running}</span> : null} />
      </nav>
      <main className="inf-main">
        {view.name === "companies" && <CompanyList onOpen={open} />}
        {view.name === "company" && <CompanyCard number={view.number} onNetwork={() => setView({ name: "network", focus: `ch:${view.number}` })} />}
        {view.name === "network" && <NetworkView focus={view.focus} onOpenCompany={open} />}
        {view.name === "lookup" && <LookupPanel onOpen={open} />}
        {view.name === "recheck" && <RecheckView onOpen={open} />}
      </main>
    </div>
  );
}

function NavItem({ icon, label, on, onClick, badge }: { icon: ReactNode; label: string; on: boolean; onClick: () => void; badge?: ReactNode }) {
  return (
    <button className={`inf-nav-item ${on ? "on" : ""}`} onClick={onClick} aria-current={on ? "page" : undefined}>
      <span className="inf-nav-icon" aria-hidden>{icon}</span>
      <span className="inf-grow">{label}</span>
      {badge}
    </button>
  );
}

const svg = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const Icon = {
  logo: svg(<><circle cx="12" cy="12" r="3" /><circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="12" cy="20" r="2" /><path d="M7 7l3 3M17 7l-3 3M12 15v3" /></>),
  companies: svg(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1" /></>),
  network: svg(<><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="8" r="2.5" /><circle cx="9" cy="18" r="2.5" /><path d="M8.3 7.2l7.4.6M7 8.3l1.4 7.3M16.6 10l-5.8 6.3" /></>),
  search: svg(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.3-4.3" /></>),
  refresh: svg(<><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20v-4h-4" /></>),
};

/** Count of queued/running lookups, polled so the nav shows activity from any view. */
function useRunningLookups() {
  const api = useApi();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const tick = () => api.lookups().then((r) => live && setN(r.lookups.filter((j) => j.status === "running" || j.status === "queued").length), () => {});
    tick();
    const t = setInterval(tick, 4000);
    return () => { live = false; clearInterval(t); };
  }, [api]);
  return n;
}
