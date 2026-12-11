"use client";

// The welcome form's "Mobile number" (v2.22.2, D-074): a searchable country list (flag, name,
// dialling code) beside the number. The country starts from the browser's language region
// ("en-GB" → United Kingdom), else India. The page checks the number for that country and sends
// it as +919876543210.
import { ChevronDown } from "lucide-react";
import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { countryFromLocales, countryList, countryMatches, flagOf } from "@/lib/countries";
import styles from "./viewer.module.scss";

const noSubscribe = () => () => {};
const browserLanguages = () => (navigator.languages ?? [navigator.language]).join(",");
const serverLanguages = () => "";

/** The country the browser suggests; "IN" until the page runs in a browser. */
export function useDetectedCountry(): string {
  const langs = useSyncExternalStore(noSubscribe, browserLanguages, serverLanguages);
  return countryFromLocales(langs ? langs.split(",") : []);
}

export function MobileField({
  id,
  label,
  optional,
  country,
  number,
  error,
  onCountry,
  onNumber,
}: {
  id: string;
  label: string;
  optional: string | null;
  country: string;
  number: string;
  error?: string;
  onCountry: (code: string) => void;
  onNumber: (value: string) => void;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>
        {label} {optional && <span className={styles.optional}>{optional}</span>}
      </label>
      <div className={styles.mobileRow}>
        <CountryPicker value={country} onChange={onCountry} numberId={id} />
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={number}
          maxLength={30}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-err` : undefined}
          onChange={(e) => onNumber(e.target.value)}
        />
      </div>
      {error && (
        <span className={styles.error} id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  );
}

function CountryPicker({
  value,
  onChange,
  numberId,
}: {
  value: string;
  onChange: (code: string) => void;
  numberId: string;
}) {
  const id = useId();
  const all = useMemo(() => countryList("IN"), []);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const picked = all.find((c) => c.code === value) ?? all[0];
  const shown = all.filter((c) => countryMatches(c, query));
  const optionId = (code: string) => `${id}-${code}`;

  const close = (focusButton: boolean) => {
    setOpen(false);
    setQuery("");
    if (focusButton) button.current?.focus();
  };
  const choose = (code: string) => {
    onChange(code);
    close(false);
    document.getElementById(numberId)?.focus();
  };
  const move = (to: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, to));
    setActive(next);
    const code = shown[next]?.code;
    if (code) document.getElementById(optionId(code))?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div
      className={styles.countryPicker}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) close(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className={styles.countryButton}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Country: ${picked.name} +${picked.dial}`}
        onClick={() => {
          setActive(0);
          setOpen((o) => !o);
        }}
      >
        <span aria-hidden>{flagOf(picked.code)}</span> +{picked.dial}
        <ChevronDown aria-hidden className={styles.countryChevron} />
      </button>
      {open && (
        <div className={styles.countryPopover}>
          <input
            autoFocus
            role="combobox"
            aria-label="Search countries"
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={shown[active] ? optionId(shown[active].code) : undefined}
            placeholder="Search country or code"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                move(active + 1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                move(active - 1);
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (shown[active]) choose(shown[active].code);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close(true);
              }
            }}
          />
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="Countries"
            className={styles.countryList}
          >
            {shown.map((c, i) => (
              <li
                key={c.code}
                id={optionId(c.code)}
                role="option"
                aria-selected={c.code === value}
                className={i === active ? styles.countryActive : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(c.code)}
              >
                <span aria-hidden>{flagOf(c.code)}</span>
                <span className={styles.countryName}>{c.name}</span>
                <span className={styles.countryDial}>+{c.dial}</span>
              </li>
            ))}
            {shown.length === 0 && <li className={styles.countryNone}>No matching country</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
