"use client";

// The end screen's five questions (F32 phase 2, PRD §6.5). Questions 1–3 are required; "Which
// tool?" appears (and is required) when question 2 is Other. Phase 2 doesn't save the answers.
import { Star } from "lucide-react";
import { useId, useRef, useState } from "react";
import { COPY } from "@/lib/content-copy";
import {
  checkEndAnswers,
  emptyAnswers,
  OTHER_TOOL,
  otherToolChoices,
  type EndAnswers,
  type EndProblems,
  type NextChoice,
} from "@/lib/content-player";
import styles from "./viewer.module.scss";

type Props = {
  toolOptions: string[];
  featureOptions: string[];
  otherToolOptions: string[];
  onSubmit: (answers: EndAnswers) => void;
};

const toggle = (list: string[], item: string) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

export function EndScreen({ toolOptions, featureOptions, otherToolOptions, onSubmit }: Props) {
  const id = useId();
  const [a, setA] = useState<EndAnswers>(emptyAnswers);
  const [problems, setProblems] = useState<EndProblems>({});
  const formRef = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<EndAnswers>) => setA((cur) => ({ ...cur, ...patch }));
  const others = otherToolChoices(toolOptions, otherToolOptions, a.tool);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = checkEndAnswers(a);
    setProblems(found);
    const first = (["q1", "q2", "q2Other", "q3"] as const).find((k) => found[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[data-q="${first}"] input`)?.focus();
      return;
    }
    onSubmit(a);
  };

  const err = (k: keyof EndProblems) =>
    problems[k] ? (
      <span className={styles.error} id={`${id}-${k}`} role="alert">
        {problems[k]}
      </span>
    ) : null;

  return (
    <form ref={formRef} className={`${styles.card} ${styles.wide}`} onSubmit={submit} noValidate>
      <h1 className={styles.title}>{COPY.end.title}</h1>
      <p className={styles.body}>{COPY.end.sub}</p>

      <fieldset
        className={styles.question}
        data-q="q1"
        aria-describedby={problems.q1 ? `${id}-q1` : undefined}
      >
        <legend>
          {COPY.end.q1} <span className={styles.required}>*</span>
        </legend>
        <div className={styles.stars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`${styles.star} ${a.rating && n <= a.rating ? styles.starOn : ""}`}
            >
              <input
                type="radio"
                name={`${id}-rating`}
                value={n}
                checked={a.rating === n}
                onChange={() => set({ rating: n })}
                aria-label={COPY.end.stars(n)}
              />
              <Star aria-hidden />
            </label>
          ))}
        </div>
        {err("q1")}
      </fieldset>

      <fieldset
        className={styles.question}
        data-q="q2"
        aria-describedby={problems.q2 ? `${id}-q2` : undefined}
      >
        <legend>
          {COPY.end.q2} <span className={styles.required}>*</span>
        </legend>
        <div className={styles.choices}>
          {[...toolOptions, OTHER_TOOL].map((t) => (
            <label key={t} className={styles.choice}>
              <input
                type="radio"
                name={`${id}-tool`}
                value={t}
                checked={a.tool === t}
                onChange={() => set({ tool: t, otherTools: a.otherTools.filter((x) => x !== t) })}
              />
              {t === OTHER_TOOL ? COPY.end.q2Other : t}
            </label>
          ))}
        </div>
        {err("q2")}
      </fieldset>
      {a.tool === OTHER_TOOL && (
        <label className={styles.field} data-q="q2Other">
          <span>
            {COPY.end.q2OtherLabel} <span className={styles.required}>*</span>
          </span>
          <input
            value={a.toolOther}
            onChange={(e) => set({ toolOther: e.target.value })}
            maxLength={200}
            aria-invalid={Boolean(problems.q2Other)}
            aria-describedby={problems.q2Other ? `${id}-q2Other` : undefined}
          />
          {err("q2Other")}
        </label>
      )}

      <fieldset
        className={styles.question}
        data-q="q3"
        aria-describedby={problems.q3 ? `${id}-q3` : undefined}
      >
        <legend>
          {COPY.end.q3} <span className={styles.required}>*</span>
        </legend>
        <div className={styles.choices}>
          {featureOptions.map((f) => (
            <label key={f} className={styles.choice}>
              <input
                type="checkbox"
                checked={a.features.includes(f)}
                onChange={() => set({ features: toggle(a.features, f) })}
              />
              {f}
            </label>
          ))}
        </div>
        {err("q3")}
      </fieldset>

      <fieldset className={styles.question}>
        <legend>{COPY.end.q4}</legend>
        <div className={styles.choices}>
          {others.map((t) => (
            <label key={t} className={styles.choice}>
              <input
                type="checkbox"
                checked={a.otherTools.includes(t)}
                onChange={() => set({ otherTools: toggle(a.otherTools, t) })}
              />
              {t}
            </label>
          ))}
        </div>
        <label className={styles.field}>
          <span className={styles.optional}>{COPY.end.q4Text}</span>
          <input
            value={a.otherText}
            onChange={(e) => set({ otherText: e.target.value })}
            maxLength={500}
          />
        </label>
      </fieldset>

      <fieldset className={styles.question}>
        <legend>{COPY.end.q5}</legend>
        <div className={styles.choices}>
          {(Object.keys(COPY.end.q5Options) as NextChoice[]).map((k) => (
            <label key={k} className={styles.choice}>
              <input
                type="radio"
                name={`${id}-next`}
                value={k}
                checked={a.next === k}
                onChange={() => set({ next: k })}
              />
              {COPY.end.q5Options[k]}
            </label>
          ))}
        </div>
      </fieldset>

      <button type="submit" className={styles.primary}>
        {COPY.end.submit}
      </button>
    </form>
  );
}
