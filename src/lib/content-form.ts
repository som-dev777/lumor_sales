// The welcome form on share links (F32, D-072, D-074): which fields it has, their defaults, and
// the mobile number's rules. Plain functions shared by the viewer page and the server.
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { FORM_FIELDS, type FormField, type FormFieldState } from "@/lib/db/enums";

export type FormConfig = Record<FormField, FormFieldState>;

/** When neither the link, the asset nor Settings → Content says otherwise. */
export const DEFAULT_FORM: FormConfig = {
  name: "required",
  email: "required",
  company: "required",
  mobile: "optional",
};

export const FORM_FIELD_LABELS: Record<FormField, string> = {
  name: "Name",
  email: "Email",
  company: "Company",
  mobile: "Mobile number",
};

/**
 * A stored form setting with every field. Settings saved before v2.22.2 have no mobile: it is
 * optional there (the default), so old links and assets ask for it without being changed;
 * except a setting with every field off ("no form"), which stays without a form.
 */
export function formConfigOf(raw: Partial<FormConfig> | null | undefined): FormConfig | null {
  if (!raw) return null;
  const noForm = (["name", "email", "company"] as const).every((f) => raw[f] === "off");
  return Object.fromEntries(
    FORM_FIELDS.map((f) => [
      f,
      raw[f] ?? (f === "mobile" ? (noForm ? "off" : "optional") : DEFAULT_FORM[f]),
    ]),
  ) as FormConfig;
}

/** "+919876543210" for a valid number in that country, else null. */
export function mobileE164(country: string, number: string): string | null {
  const digits = number.trim();
  if (!digits) return null;
  const p = parsePhoneNumberFromString(digits, country.toUpperCase() as CountryCode);
  return p?.isValid() ? p.number : null;
}

/** A number as the server receives it: E.164 and valid, else null. */
export function cleanE164(value: string | null | undefined): string | null {
  if (!value || !/^\+[1-9]\d{6,14}$/.test(value)) return null;
  const p = parsePhoneNumberFromString(value);
  return p?.isValid() ? p.number : null;
}

/** "+91 98765 43210" for showing a stored E.164 number; as stored if it can't be read. */
export function showMobile(value: string | null | undefined): string | null {
  if (!value) return null;
  return parsePhoneNumberFromString(value)?.formatInternational() ?? value;
}
