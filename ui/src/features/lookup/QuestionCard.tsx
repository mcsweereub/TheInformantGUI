import { useId, useState } from "react";
import type { Question } from "../../api/types";

/** One question for the user: pick an option, type an answer, or skip it. */
export function QuestionCard({
  question,
  title,
  onAnswer,
  skippable = true,
}: {
  question: Question;
  title?: string;
  /** null = skipped. Rejecting shows the reason and leaves the question open. */
  onAnswer: (answer: string | null) => Promise<void>;
  skippable?: boolean;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string>();
  const heading = useId();

  const send = async (answer: string | null) => {
    setSending(true);
    setErr(undefined);
    try {
      await onAnswer(answer);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };

  return (
    <section className="inf-question" aria-labelledby={heading}>
      {title && <p className="inf-question-kicker">{title}</p>}
      <h3 id={heading}>{question.text}</h3>
      {question.why && <p className="inf-muted inf-small">{question.why}</p>}
      {question.options.length > 0 && (
        <div className="inf-question-options">
          {question.options.map((o) => (
            <button key={o.value} disabled={sending} onClick={() => send(o.value)}>
              <strong>{o.label}</strong>
              {o.detail && <span className="inf-muted inf-small">{o.detail}</span>}
            </button>
          ))}
        </div>
      )}
      <form
        className="inf-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send(text.trim());
        }}
      >
        {question.free_text && (
          <>
            <input
              className="inf-input inf-grow"
              aria-labelledby={heading}
              placeholder={question.placeholder ?? "Your answer"}
              maxLength={500}
              value={text}
              disabled={sending}
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" disabled={sending || !text.trim()}>
              Answer
            </button>
          </>
        )}
        {skippable && (
          <button type="button" className="inf-link" disabled={sending} onClick={() => send(null)}>
            Skip
          </button>
        )}
      </form>
      {err && <p className="inf-error">{err}</p>}
    </section>
  );
}
