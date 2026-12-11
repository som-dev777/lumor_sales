// Every country with its flag and dialling code (D-042, D-074). Shared by the booking page's
// phone field and the viewer form's mobile number; no app code, so the viewer can use it.
import { getCountries, getCountryCallingCode, type CountryCode } from "libphonenumber-js";

export type Country = { code: CountryCode; name: string; dial: string };

/** 🇮🇳 from "IN". */
export const flagOf = (code: string) =>
  String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/** All countries, `first` at the top, then by name. */
export function countryList(first: string = "IN"): Country[] {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    names = null;
  }
  const rows = getCountries().map((code) => ({
    code,
    name: names?.of(code) ?? code,
    dial: getCountryCallingCode(code),
  }));
  rows.sort((a, b) =>
    a.code === first ? -1 : b.code === first ? 1 : a.name.localeCompare(b.name),
  );
  return rows;
}

const KNOWN = new Set<string>(getCountries());

/**
 * The country from the browser's languages ("en-GB" → GB, "hi-IN" → IN), else India.
 * A language without a region (plain "en") says nothing about the country.
 */
export function countryFromLocales(locales: readonly string[] | undefined): CountryCode {
  for (const tag of locales ?? []) {
    let region: string | undefined;
    try {
      region = new Intl.Locale(tag).region;
    } catch {
      region = undefined;
    }
    if (region && KNOWN.has(region.toUpperCase())) return region.toUpperCase() as CountryCode;
  }
  return "IN";
}

/** Matches a search box: country name, code ("IN") or dialling code ("+91", "91"). */
export function countryMatches(c: Country, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^\+/, "");
  if (!q) return true;
  return c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.dial.startsWith(q);
}
