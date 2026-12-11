"use client";

// A viewer page from welcome to thank-you (F32 phase 2, PRD §6): welcome (+ mode and form) →
// player → end screen → thank-you; decks: welcome (+ form) → deck viewer. A share link reports
// what happens (phase 3, D-072); previews report nothing.
import Image from "next/image";
import { useCallback, useId, useState } from "react";
import { COPY, LUMOR_SITE } from "@/lib/content-copy";
import { mobileE164 } from "@/lib/content-form";
import { viewerFileUrl, type EndAnswers, type Mode } from "@/lib/content-player";
import { countryList } from "@/lib/countries";
import { FORM_FIELDS, type FormField } from "@/lib/db/enums";
import type { ViewerData } from "@/server/content/viewer";
import { DeckViewer } from "./DeckViewer";
import { EndScreen } from "./EndScreen";
import { MobileField, useDetectedCountry } from "./MobileField";
import { Player } from "./Player";
import { TrackerProvider, useTrack } from "./tracker";
import styles from "./viewer.module.scss";

type Stage = "welcome" | "player" | "end" | "thanks" | "deck";
type Field = FormField;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ViewerApp({ data, record }: { data: ViewerData; record: boolean }) {
  return (
    <TrackerProvider token={data.token} preview={data.preview} enabled={data.tracked && !record}>
      <Stages data={data} record={record} />
    </TrackerProvider>
  );
}

function Stages({ data, record }: { data: ViewerData; record: boolean }) {
  const track = useTrack();
  const isDeck = data.type === "deck";
  const [stage, setStage] = useState<Stage>(record && !isDeck ? "player" : "welcome");
  const [guest, setGuest] = useState(false);
  const [mode, setMode] = useState<Mode>(data.mode);
  const [run, setRun] = useState(0);
  const [values, setValues] = useState<Record<Field, string>>({
    name: data.firstName ?? "",
    email: "",
    company: data.companyName ?? "",
    mobile: "",
  });
  // The mobile number's country: the viewer's pick, else the browser's region, else India.
  const detected = useDetectedCountry();
  const [pickedCountry, setPickedCountry] = useState<string | null>(null);
  const country = pickedCountry ?? detected;
  const [answers, setAnswers] = useState<EndAnswers | null>(null);
  const onDone = useCallback(() => setStage("end"), []);

  const pill =
    data.internal && !record ? <span className={styles.pill}>{COPY.internalPill}</span> : null;

  if (stage === "player" && data.player) {
    return (
      <Player
        key={run}
        data={data.player}
        title={data.title}
        initialMode={mode}
        record={record}
        internal={data.internal}
        onDone={onDone}
      />
    );
  }

  if (stage === "deck" && data.deck) {
    return (
      <main className={styles.page}>
        {pill}
        <DeckViewer
          title={data.title}
          pdfUrl={data.deck.pdfUrl}
          downloadUrl={data.deck.downloadUrl}
          downloadName={data.deck.downloadName}
        />
      </main>
    );
  }

  if (stage === "end") {
    return (
      <main className={styles.page}>
        {pill}
        <EndScreen
          toolOptions={data.toolOptions}
          featureOptions={data.featureOptions}
          onSubmit={(a) => {
            track("end_submit", { ...a });
            setAnswers(a);
            setStage("thanks");
          }}
        />
      </main>
    );
  }

  if (stage === "thanks") {
    const first = values.name.trim().split(/\s+/)[0] || (guest ? null : data.firstName);
    const next = answers?.next ?? "exploring";
    return (
      <main className={styles.page}>
        {pill}
        <section className={styles.card} aria-labelledby="thanks-title">
          <h1 className={styles.title} id="thanks-title">
            {COPY.thanks.title(first)}
          </h1>
          {next === "call" &&
            (data.bookingUrl ? (
              <a
                className={styles.primary}
                href={data.bookingUrl}
                target="_blank"
                rel="noopener"
                onClick={() => track("cta_click", { which: "book_call" })}
              >
                {COPY.thanks.bookCall}
              </a>
            ) : (
              <p className={styles.body}>{COPY.thanks.reachOut}</p>
            ))}
          {next === "trial" && <p className={styles.body}>{COPY.thanks.trial}</p>}
          {next === "exploring" && (
            <a
              className={styles.primary}
              href={LUMOR_SITE}
              rel="noopener"
              onClick={() => track("cta_click", { which: "visit_site" })}
            >
              {COPY.thanks.visit}
            </a>
          )}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              track("restart", { from: "thanks" });
              setRun((n) => n + 1);
              setStage("player");
            }}
          >
            {COPY.thanks.watchAgain}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      {pill}
      <Welcome
        data={data}
        guest={guest}
        mode={mode}
        values={values}
        country={country}
        onCountry={setPickedCountry}
        onMode={setMode}
        onValues={setValues}
        onGuest={() => {
          setGuest(true);
          setValues((v) => ({ ...v, name: "" }));
        }}
        onStart={() => {
          // Only what the viewer actually filled in (a field left empty or switched off isn't sent).
          const shown = FORM_FIELDS.filter((f) => data.form[f] !== "off" && values[f].trim());
          if (shown.length) {
            track(
              "form_submit",
              Object.fromEntries(
                shown.map((f) => [
                  f,
                  // Checked on the form: +919876543210.
                  f === "mobile" ? mobileE164(country, values.mobile) : values[f].trim(),
                ]),
              ),
            );
          }
          if (!isDeck) track("start", { mode });
          setStage(isDeck ? "deck" : "player");
        }}
      />
    </main>
  );
}

function Welcome({
  data,
  guest,
  mode,
  values,
  country,
  onCountry,
  onMode,
  onValues,
  onGuest,
  onStart,
}: {
  data: ViewerData;
  guest: boolean;
  mode: Mode;
  values: Record<Field, string>;
  country: string;
  onCountry: (code: string) => void;
  onMode: (m: Mode) => void;
  onValues: (v: Record<Field, string>) => void;
  onGuest: () => void;
  onStart: () => void;
}) {
  const id = useId();
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({});
  const isDeck = data.type === "deck";
  const first = guest ? null : data.firstName;
  const company = guest ? null : data.companyName;
  const fields = FORM_FIELDS.filter((f) => data.form[f] !== "off");

  const title = first
    ? COPY.welcome.personTitle(first)
    : company
      ? COPY.welcome.companyTitle(company)
      : COPY.welcome.genericTitle;
  const body = isDeck
    ? first || company
      ? COPY.welcome.deckBodyFor
      : COPY.welcome.deckBodyGeneric
    : first
      ? COPY.welcome.personBody(data.minutes)
      : COPY.welcome.genericBody(data.minutes);

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    const found: Partial<Record<Field, string>> = {};
    for (const f of fields) {
      const v = values[f].trim();
      if (!v && data.form[f] === "required") found[f] = COPY.form.required(COPY.form[f]);
      else if (f === "email" && v && !EMAIL.test(v)) found[f] = COPY.form.badEmail;
      else if (f === "mobile" && v && !mobileE164(country, v)) {
        found[f] = COPY.form.badMobile(
          countryList().find((c) => c.code === country)?.name ?? country,
        );
      }
    }
    setProblems(found);
    const firstBad = fields.find((f) => found[f]);
    if (firstBad) {
      document.getElementById(`${id}-${firstBad}`)?.focus();
      return;
    }
    onStart();
  };

  return (
    <form className={styles.card} onSubmit={start} noValidate aria-labelledby={`${id}-title`}>
      <div className={styles.brand}>
        <Image
          src="/lumor-logo.png"
          alt="Lumor"
          width={110}
          height={32}
          className={styles.brandLogo}
          priority
        />
        {data.hasLogo && (
          <>
            <span className={styles.times} aria-hidden>
              ×
            </span>
            <Image
              src={viewerFileUrl(data.token, "logo")}
              alt={data.companyName ?? "Client"}
              width={140}
              height={36}
              unoptimized
              className={styles.clientLogo}
            />
          </>
        )}
      </div>
      <h1 className={styles.title} id={`${id}-title`}>
        {title}
      </h1>
      <p className={styles.body}>{body}</p>

      {!isDeck && (
        <fieldset className={styles.modes}>
          <legend>{COPY.welcome.modeLegend}</legend>
          {(["guided", "autoplay"] as const).map((m) => (
            <label key={m} className={styles.mode}>
              <input
                type="radio"
                name={`${id}-mode`}
                value={m}
                checked={mode === m}
                onChange={() => onMode(m)}
              />
              <strong>{COPY.modes[m].label}</strong>
              <span>{COPY.modes[m].hint}</span>
            </label>
          ))}
        </fieldset>
      )}

      {fields.length > 0 && (
        <div className={styles.form}>
          {fields.map((f) =>
            f === "mobile" ? (
              <MobileField
                key={f}
                id={`${id}-${f}`}
                label={COPY.form.mobile}
                optional={data.form.mobile === "optional" ? COPY.form.optional : null}
                country={country}
                number={values.mobile}
                error={problems.mobile}
                onCountry={onCountry}
                onNumber={(v) => onValues({ ...values, mobile: v })}
              />
            ) : (
              <label key={f} className={styles.field}>
                <span>
                  {COPY.form[f]}{" "}
                  {data.form[f] === "optional" && (
                    <span className={styles.optional}>{COPY.form.optional}</span>
                  )}
                </span>
                <input
                  id={`${id}-${f}`}
                  type={f === "email" ? "email" : "text"}
                  autoComplete={f === "name" ? "name" : f === "email" ? "email" : "organization"}
                  value={values[f]}
                  maxLength={200}
                  required={data.form[f] === "required"}
                  aria-invalid={Boolean(problems[f])}
                  aria-describedby={problems[f] ? `${id}-${f}-err` : undefined}
                  onChange={(e) => onValues({ ...values, [f]: e.target.value })}
                />
                {problems[f] && (
                  <span className={styles.error} id={`${id}-${f}-err`}>
                    {problems[f]}
                  </span>
                )}
              </label>
            ),
          )}
          <p className={styles.privacy}>
            {COPY.form.privacy}
            {data.privacyPolicyUrl && (
              <>
                {" "}
                <a href={data.privacyPolicyUrl} target="_blank" rel="noopener">
                  {COPY.form.privacyLink}
                </a>
              </>
            )}
          </p>
        </div>
      )}

      <button type="submit" className={styles.primary}>
        {isDeck ? COPY.welcome.viewDeck : COPY.welcome.start}
      </button>
      {first && (
        <button type="button" className={styles.linkButton} onClick={onGuest}>
          {COPY.welcome.notYou(first)}
        </button>
      )}
    </form>
  );
}
