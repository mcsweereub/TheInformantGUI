// What is particular to this company: findings and figures in its own words, and the points its
// sources leave open. TheInformant checks every quote word for word before saving it.
import { useApi } from "../../api/client";
import { QuestionCard } from "../lookup/QuestionCard";
import { Section, type P } from "./parts";

const unique = (items: any[]) => items.flatMap((i) => i.sources ?? []);

export function OwnWords({ number, p, onSaved }: { number: string; p: P; onSaved: () => void }) {
  const api = useApi();
  const findings: any[] = p.findings ?? [];
  const measures: any[] = p.measures ?? [];
  const open: any[] = p.open_questions ?? [];
  const answers: any[] = p.answers ?? [];

  return (
    <>
      {open.length > 0 && (
        <Section title="Can you settle these?" count={open.length} wide>
          <p className="inf-muted inf-small">
            Its own pages leave these unclear. Your answers are saved with the company and used the next time insights
            are written.
          </p>
          <div className="inf-question-list">
            {open.map((q) => (
              <QuestionCard
                key={q.id}
                skippable={false}
                question={{
                  id: q.id,
                  text: q.question,
                  why: q.why,
                  options: (q.options ?? []).map((o: string) => ({ value: o, label: o })),
                  free_text: true,
                  placeholder: q.options?.length ? "or answer in your own words" : "Your answer",
                }}
                onAnswer={async (answer) => {
                  await api.answerOpenQuestion(number, q.id, answer ?? "");
                  onSaved();
                }}
              />
            ))}
          </div>
        </Section>
      )}

      {findings.length > 0 && (
        <Section title="What sets it apart" count={findings.length} wide sources={unique(findings)}>
          <ul className="inf-findings">
            {findings.map((f, i) => (
              <li key={i}>
                <span className="inf-finding-topic">{f.topic}</span>
                <p>{f.text}</p>
                {f.why_it_matters && <p className="inf-muted">{f.why_it_matters}</p>}
                <blockquote>“{f.quote}”</blockquote>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {measures.length > 0 && (
        <Section title="Figures it gives about itself" count={measures.length} wide sources={unique(measures)}>
          <dl className="inf-measures">
            {measures.map((m, i) => (
              <div key={i} title={`“${m.quote}”`}>
                <dt>{m.name}</dt>
                <dd>{m.value}</dd>
                {m.period && <dd className="inf-muted inf-small">{m.period}</dd>}
              </div>
            ))}
          </dl>
        </Section>
      )}

      {answers.length > 0 && (
        <Section title="What you told it" count={answers.length} wide>
          <dl className="inf-kv">
            {answers.map((a) => (
              <div key={a.id}>
                <dt>{a.question}</dt>
                <dd>{a.answer}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </>
  );
}
