// The hub contract: a hub imports { InformantModule, manifest } and renders the component.
import "@fontsource-variable/inter";
import "../styles/base.css";
import "../styles/profile.css";
import "../styles/readability.css";
import "../styles/charts.css";
import "../styles/front.css";
import { useMemo } from "react";
import { App } from "./App";
import { ApiContext, createApi } from "../api/client";
import { ThemeProvider, type ThemePackage } from "../theme";

export interface HubModuleProps {
  /** Base URL of this app's backend, e.g. http://127.0.0.1:51234 ("" = same origin). */
  apiBase: string;
  /** Session token the backend was started with (sent as X-Hub-Token). */
  token?: string;
  /** A theme package chosen by the hub. Omitted: the shared appearance settings are used. */
  themePackage?: ThemePackage;
  /** Lets the hub open another app's view, e.g. navigate("otherapp", "/thing/1"). */
  navigate?: (appId: string, path: string) => void;
}

export const manifest = { id: "informant", name: "The Informant", icon: "network" } as const;

export function InformantModule({ apiBase, token, themePackage }: HubModuleProps) {
  const api = useMemo(() => createApi(apiBase, token), [apiBase, token]);
  return (
    <ApiContext.Provider value={api}>
      <ThemeProvider override={themePackage}>
        {(vars, theme) => (
          // All styles are scoped under .inf so the module can't restyle the hub.
          <div className="inf" data-mode={theme.mode} style={vars}>
            <App />
          </div>
        )}
      </ThemeProvider>
    </ApiContext.Provider>
  );
}
