// The hub contract: a hub imports { InformantModule, manifest } and renders the component.
import "@fontsource-variable/inter";
import "./styles.css";
import "./profile.css";
import { useMemo } from "react";
import { App } from "./App";
import { ApiContext, createApi } from "./api";

export interface HubModuleProps {
  /** Base URL of this app's backend, e.g. http://127.0.0.1:51234 ("" = same origin). */
  apiBase: string;
  /** Session token the backend was started with (sent as X-Hub-Token). */
  token?: string;
  /** "light" | "dark"; follows the OS when omitted. */
  theme?: "light" | "dark";
  /** Lets the hub open another app's view, e.g. navigate("otherapp", "/thing/1"). */
  navigate?: (appId: string, path: string) => void;
}

export const manifest = { id: "informant", name: "The Informant", icon: "network" } as const;

export function InformantModule({ apiBase, token, theme }: HubModuleProps) {
  const api = useMemo(() => createApi(apiBase, token), [apiBase, token]);
  return (
    <ApiContext.Provider value={api}>
      {/* All styles are scoped under .inf so the module can't restyle the hub. */}
      <div className="inf" data-theme={theme}>
        <App />
      </div>
    </ApiContext.Provider>
  );
}
