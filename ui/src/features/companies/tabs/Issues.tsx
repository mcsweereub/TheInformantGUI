import type { DataIssue } from "../../../api/types";
import { label } from "../parts";

const GROUPS: [DataIssue["severity"], string, string][] = [
  ["error", "Failed steps & errors", "Something went wrong, so data from these steps is missing or incomplete."],
  ["warning", "Warnings", "Data was skipped, capped or looks doubtful."],
  ["info", "For information", "Context about how the data was gathered."],
];
const ICON = { error: "✕", warning: "!", info: "i" };

/** Every issue with the profile's data, worst first. */
export function Issues({ issues, onRecheck }: { issues: DataIssue[]; onRecheck?: () => void }) {
  if (!issues.length)
    return (
      <div className="inf-sec inf-pad">
        <p>No data issues were found in this profile.</p>
      </div>
    );
  const errors = issues.filter((i) => i.severity === "error").length;
  return (
    <div className="inf-issues">
      {errors > 0 && (
        <div className="inf-alert error">
          <strong>
            {errors} step{errors === 1 ? "" : "s"} failed during this lookup.
          </strong>{" "}
          The sections they feed are missing or incomplete.
          {onRecheck && (
            <>
              {" "}
              <button className="inf-link" onClick={onRecheck}>
                Re-run it from Recheck
              </button>{" "}
              once the cause is fixed.
            </>
          )}
        </div>
      )}
      {GROUPS.map(([sev, title, hint]) => {
        const list = issues.filter((i) => i.severity === sev);
        if (!list.length) return null;
        return (
          <section key={sev} className={`inf-sec inf-issue-group ${sev}`}>
            <header className="inf-sec-head">
              <h3>
                {title}
                <span className="inf-sec-count">{list.length}</span>
              </h3>
              <span className="inf-grow" />
              <span className="inf-muted inf-small">{hint}</span>
            </header>
            <ul className="inf-issue-list">
              {list.map((i, n) => (
                <li key={n} className={i.severity}>
                  <span className="inf-issue-icon" aria-label={i.severity}>
                    {ICON[i.severity]}
                  </span>
                  <div className="inf-grow">
                    <div className="inf-issue-title">{i.title}</div>
                    {i.detail && <div className="inf-issue-detail">{i.detail}</div>}
                  </div>
                  <span className="inf-badge">{label(i.section)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
