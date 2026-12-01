"""Data issues: everything that went wrong or looks doubtful in a saved profile, in one list.

TheInformant keeps going when a step fails and records why in that section's `notes`. Those
notes are classified here (error = a step failed; warning = something was skipped, capped or
looks doubtful; info = context), and a few checks of our own are added.
"""

from __future__ import annotations

import re
from typing import Any

ERROR_RE = re.compile(
    r"\bfail(ed|ure|s)?\b|\berror\b|exception|timed? ?out|timeout|refused|denied|forbidden|"
    r"\b(40[13]|429|5\d\d)\b|blocked|could ?n[o']t|unable to|too low|invalid|not written",
    re.I,
)
WARNING_RE = re.compile(
    r"skipp|only the first|capped|truncat|disallow|robots|"
    r"stale|lapsed|not compared|doubt|not judged|dropped|ignored|pdf.only",
    re.I,
)
# "no X found" is normal for optional sources (most small companies have no LEI): info.
SEVERITY_ORDER = {"error": 0, "warning": 1, "info": 2}
LEGAL_SUFFIXES = {"limited", "ltd", "ltd.", "plc", "llp", "lp", "cic", "uk", "(uk)", "company", "co", "co."}


def classify(note: str) -> str:
    if ERROR_RE.search(note):
        return "error"
    if WARNING_RE.search(note):
        return "warning"
    return "info"


def _notes(profile: dict[str, Any]) -> list[tuple[str, str]]:
    """(section, note) for every `notes` list anywhere in the profile."""
    out: list[tuple[str, str]] = []

    def walk(v: Any, section: str) -> None:
        if isinstance(v, list):
            for x in v:
                walk(x, section)
        elif isinstance(v, dict):
            for k, x in v.items():
                if k == "notes" and isinstance(x, list):
                    out.extend((section, str(n)) for n in x)
                else:
                    walk(x, section)

    for section, v in profile.items():
        walk(v, section)
    return out


def _phrase(name: str) -> str:
    words = (name or "").lower().split()
    while words and words[-1] in LEGAL_SUFFIXES:
        words.pop()
    return " ".join(words)


def _issue(severity: str, section: str, title: str, detail: str | None = None) -> dict[str, Any]:
    return {"severity": severity, "section": section, "title": title, "detail": detail}


def llm_failure(note: str) -> str:
    if re.search(r"credit balance is too low", note, re.I):
        return "the Anthropic account has no credit left"
    if re.search(r"timed? ?out|timeout", note, re.I):
        return "the model timed out"
    if re.search(r"connect|refused|not running", note, re.I):
        return "the model couldn't be reached (is Ollama running?)"
    return "the model returned an error"


def data_issues(
    profile: dict[str, Any], *, current_schema: str | None = None, unreadable: list[str] | None = None
) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    for section, note in _notes(profile):
        if re.search(r"LLM request failed|LLM .*(failed|error|timed out)", note, re.I):
            issues.append(
                _issue(
                    "error",
                    section,
                    f"LLM step failed: {llm_failure(note)}",
                    "No AI summary, products, history or key facts were extracted. " + note,
                )
            )
        else:
            severity = classify(note)
            title = note if len(note) <= 140 else note[:137] + "..."
            issues.append(_issue(severity, section, title, note if title != note else None))

    if current_schema and profile.get("schema_version") not in (None, current_schema):
        issues.append(
            _issue(
                "warning",
                "profile",
                f"Saved by an older version (schema {profile.get('schema_version')})",
                f"Sections added since then are missing. Current schema is {current_schema}; re-run the lookup.",
            )
        )
    for s in unreadable or []:
        issues.append(
            _issue(
                "warning",
                s,
                f"The '{s}' section uses an old format and can't be shown",
                "It is still in the original JSON.",
            )
        )
    fin = profile.get("financials") or {}
    if not fin.get("periods") and fin.get("latest_filing_format") == "pdf":
        issues.append(
            _issue("warning", "financials", "Latest accounts are PDF-only and no figures were read")
        )
    website = profile.get("website") or {}
    if (
        website.get("url")
        and not website.get("llm_model")
        and not any(i["title"].startswith("LLM step failed") for i in issues)
    ):
        issues.append(
            _issue(
                "info",
                "website",
                "The LLM didn't run for this lookup",
                "There is no AI summary, products, history or key facts.",
            )
        )

    # Web mentions should name the company; ones that don't are probably about someone else.
    ident = profile.get("identity") or {}
    phrase = _phrase(ident.get("name", ""))
    host = re.sub(r"^https?://(www\.)?", "", (ident.get("website") or "")).split("/")[0].lower()
    items = (profile.get("web_mentions") or {}).get("items") or []
    if phrase and items:
        odd = [
            m
            for m in items
            if phrase not in f"{m.get('title', '')} {m.get('snippet', '')}".lower()
            and not (
                host and host in f"{m.get('title', '')} {m.get('snippet', '')} {m.get('url', '')}".lower()
            )
        ]
        if odd:
            issues.append(
                _issue(
                    "warning",
                    "web_mentions",
                    f'{len(odd)} of {len(items)} web mentions don\'t name "{phrase}": they may be about another company',
                    "; ".join(m.get("title", "") for m in odd[:5]),
                )
            )

    insights = profile.get("insights") or {}
    if (
        insights.get("based_on")
        and profile.get("generated_at")
        and insights["based_on"] < profile["generated_at"]
    ):
        issues.append(
            _issue(
                "info",
                "insights",
                "Insights were written from an earlier lookup",
                "Regenerate them to reflect the latest data.",
            )
        )
    return sorted(issues, key=lambda i: SEVERITY_ORDER[i["severity"]])
