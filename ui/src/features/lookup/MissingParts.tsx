import { useEffect, useState } from "react";
import { useApi } from "../../api/client";
import type { ComponentStatus } from "../../api/types";

/** Shown only when a program lookups use isn't installed: what it's for, and one button to install it. */
export function MissingParts() {
  const api = useApi();
  const [status, setStatus] = useState<ComponentStatus>();
  const [error, setError] = useState<string>();

  // An older backend doesn't have this yet: then there's nothing to show.
  useEffect(() => {
    api.components().then(setStatus, () => {});
  }, [api]);

  useEffect(() => {
    if (!status?.busy) return;
    const t = setTimeout(
      () => api.components().then(setStatus, () => setStatus((s) => (s ? { ...s } : s))), // try again
      2000,
    );
    return () => clearTimeout(t);
  }, [api, status]);

  const install = () => {
    setError(undefined);
    api.installComponents().then(setStatus, (e) => setError(e instanceof Error ? e.message : String(e)));
  };

  const missing = status?.components.filter((c) => c.state === "missing") ?? [];
  // The missing key has its own notice in LookupOptions.
  const todo = status?.components.filter((c) => c.state === "needs_you" && c.id !== "companies_house_key") ?? [];
  if (!status || (!status.busy && !missing.length && !todo.length)) return null;
  return (
    <div className="inf-notice inf-missing" role="status">
      {missing.length > 0 && (
        <div className="inf-row">
          <span className="inf-grow">Not installed: {missing.map((c) => `${c.name} (${c.purpose})`).join(", ")}.</span>
          <button disabled={status.busy} onClick={install}>
            {status.busy ? "Installing…" : "Install"}
          </button>
        </div>
      )}
      {status.busy && (
        <p>
          {status.installing ? `Installing ${status.installing}.` : "Installing."} This can take a few minutes, and
          Windows may ask for permission.
        </p>
      )}
      {missing.map((c) => c.error && <p key={c.id}>{`${c.name} didn't install: ${c.error}`}</p>)}
      {todo.map((c) => (
        <p key={c.id}>{`${c.name}: ${c.detail}`}</p>
      ))}
      {error && <p>The install didn't start: {error}</p>}
    </div>
  );
}
