// The welcome form's fields and the mobile number's rules (v2.22.2, D-074).
import { describe, expect, it } from "vitest";
import { cleanE164, DEFAULT_FORM, formConfigOf, mobileE164, showMobile } from "./content-form";
import { countryFromLocales, countryList, countryMatches } from "./countries";

describe("form settings", () => {
  it("the default: name, email and company required, mobile optional", () => {
    expect(DEFAULT_FORM).toEqual({
      name: "required",
      email: "required",
      company: "required",
      mobile: "optional",
    });
  });

  it("a setting saved before mobile existed reads mobile as optional; nothing else changes", () => {
    expect(formConfigOf({ name: "off", email: "required", company: "optional" })).toEqual({
      name: "off",
      email: "required",
      company: "optional",
      mobile: "optional",
    });
    expect(
      formConfigOf({ name: "required", email: "required", company: "required", mobile: "off" }),
    ).toMatchObject({ mobile: "off" });
    // "No form" before v2.22.2 stays no form.
    expect(formConfigOf({ name: "off", email: "off", company: "off" })).toMatchObject({
      mobile: "off",
    });
    expect(formConfigOf(null)).toBeNull();
  });
});

describe("mobile numbers", () => {
  it("valid for the chosen country → E.164", () => {
    expect(mobileE164("IN", "98765 43210")).toBe("+919876543210");
    expect(mobileE164("IN", "098765-43210")).toBe("+919876543210");
    expect(mobileE164("GB", "07911 123456")).toBe("+447911123456");
    expect(mobileE164("US", "(201) 555-0123")).toBe("+12015550123");
  });

  it("wrong for the country, too short or empty → null", () => {
    expect(mobileE164("IN", "12345")).toBeNull();
    expect(mobileE164("GB", "98765 43210")).toBeNull();
    expect(mobileE164("IN", "   ")).toBeNull();
  });

  it("the server keeps only valid E.164", () => {
    expect(cleanE164("+919876543210")).toBe("+919876543210");
    expect(cleanE164("9876543210")).toBeNull();
    expect(cleanE164("+9112")).toBeNull();
    expect(cleanE164("+91 98765 43210")).toBeNull();
    expect(cleanE164(null)).toBeNull();
  });

  it("shown with spaces", () => {
    expect(showMobile("+919876543210")).toBe("+91 98765 43210");
    expect(showMobile(null)).toBeNull();
  });
});

describe("countries", () => {
  it("from the browser's languages, else India", () => {
    expect(countryFromLocales(["en-GB", "en"])).toBe("GB");
    expect(countryFromLocales(["en", "hi-IN"])).toBe("IN");
    expect(countryFromLocales(["en-US"])).toBe("US");
    expect(countryFromLocales(["en"])).toBe("IN");
    expect(countryFromLocales([])).toBe("IN");
    expect(countryFromLocales(undefined)).toBe("IN");
  });

  it("India first, each with a dialling code; search by name, code or dial", () => {
    const all = countryList("IN");
    expect(all[0]).toMatchObject({ code: "IN", dial: "91" });
    const uk = all.find((c) => c.code === "GB")!;
    expect(countryMatches(uk, "united king")).toBe(true);
    expect(countryMatches(uk, "gb")).toBe(true);
    expect(countryMatches(uk, "+44")).toBe(true);
    expect(countryMatches(uk, "91")).toBe(false);
    expect(countryMatches(uk, "")).toBe(true);
  });
});
