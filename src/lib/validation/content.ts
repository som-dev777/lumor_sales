// Form rules for the Content Library (F32, D-069). Used in the browser and again on the server
// (the app's forms and Claude's tools go through the same rules).
import { z } from "zod";
import {
  CONTENT_MODES,
  CONTENT_SCOPES,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  DECK_DOWNLOADS,
  FORM_FIELD_STATES,
  type ContentType,
} from "../db/enums";

/** The ID prefix for each type: TUT-001, DEMO-001, DECK-001. */
export const CODE_PREFIX: Record<ContentType, string> = {
  tutorial: "TUT",
  demo: "DEMO",
  deck: "DECK",
};

/** An asset ID: prefix, a dash, at least 3 digits. */
export const CODE_PATTERN = /^(TUT|DEMO|DECK)-(\d{3,6})$/;

/** 30 MB at most per file (PRD §11), sent in pieces of 2 MB at most. */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
export const CHUNK_BYTES = 2 * 1024 * 1024;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const optionalHttps = z
  .string()
  .trim()
  .max(500, "That link is too long.")
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => {
    if (v === null) return true;
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Use a full link starting with https://");

export const formConfigSchema = z.object({
  name: z.enum(FORM_FIELD_STATES),
  email: z.enum(FORM_FIELD_STATES),
  company: z.enum(FORM_FIELD_STATES),
  // v2.22.2 (D-074): a setting without it means optional.
  mobile: z.enum(FORM_FIELD_STATES).default("optional"),
});

const tagsSchema = z
  .array(z.string().trim().min(1).max(30, "Tags have at most 30 characters."))
  .max(15, "Use at most 15 tags.")
  .transform((tags) => [...new Set(tags.map((t) => t.toLowerCase()))]);

/** The details an asset has (everything but its type and ID). */
const detailFields = {
  title: z.string().trim().min(2, "Enter a title.").max(120, "Use at most 120 characters."),
  description: optionalText(2000),
  scope: z.enum(CONTENT_SCOPES),
  companyId: z
    .string()
    .trim()
    .max(100)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  baseAssetCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  status: z.enum(CONTENT_STATUSES),
  tags: tagsSchema,
  defaultMode: z.enum(CONTENT_MODES).nullable(),
  defaultFormConfig: formConfigSchema.nullable(),
  estimatedMinutes: z
    .number()
    .int("Use whole minutes.")
    .min(1, "At least 1 minute.")
    .max(120, "At most 120 minutes.")
    .nullable(),
  notes: optionalText(2000),
  deckDownload: z.enum(DECK_DOWNLOADS),
};

const scopeRule = (v: { scope: string; companyId: string | null }) =>
  v.scope === "standard" || v.companyId !== null;
const scopeIssue = {
  message: "Choose the company this is made for.",
  path: ["companyId"],
};

export const assetCreateSchema = z
  .object({
    type: z.enum(CONTENT_TYPES),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .max(20)
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || CODE_PATTERN.test(v), "Use an ID like DEMO-007."),
    ...detailFields,
    status: z.enum(["draft", "ready"]).default("draft"),
    tags: tagsSchema.default([]),
    defaultMode: z.enum(CONTENT_MODES).nullable().default(null),
    defaultFormConfig: formConfigSchema.nullable().default(null),
    estimatedMinutes: detailFields.estimatedMinutes.default(null),
    deckDownload: z.enum(DECK_DOWNLOADS).default("pdf"),
  })
  .refine(scopeRule, scopeIssue);
export type AssetCreateInput = z.input<typeof assetCreateSchema>;
export type AssetCreateData = z.output<typeof assetCreateSchema>;

/** A change: only the fields sent are changed. */
export const assetPatchSchema = z.object(detailFields).partial();
export type AssetPatchInput = z.input<typeof assetPatchSchema>;
export type AssetPatchData = z.output<typeof assetPatchSchema>;

const optionList = (what: string, min: number) =>
  z
    .array(z.string().trim().min(1).max(80, `Each ${what} has at most 80 characters.`))
    .min(min, `Add at least ${min} ${what}.`)
    .max(30, `Use at most 30 ${what}s.`)
    .transform((list) => [...new Set(list)]);

export const contentSettingsSchema = z.object({
  privacyPolicyUrl: optionalHttps,
  bookingUrl: optionalHttps,
  toolOptions: optionList("tool", 1),
  featureOptions: optionList("feature", 1),
  otherToolOptions: optionList("option", 0),
  defaultFormConfig: formConfigSchema,
  defaultMode: z.enum(CONTENT_MODES),
});
export type ContentSettingsInput = z.input<typeof contentSettingsSchema>;
export type ContentSettingsData = z.output<typeof contentSettingsSchema>;

/** The file name's ending for each kind of upload. */
export const UPLOAD_EXTENSION = { package: ".zip", pdf: ".pdf", pptx: ".pptx" } as const;

// --- Phase 3 (D-072): share links ---------------------------------------------------------------

export const MAX_SHARE_ASSETS = 20;
export const MAX_SHARE_PEOPLE = 50;

/** Who the links are for: people (one link each per asset), a company, or anyone. */
export const shareTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("people"),
    personIds: z
      .array(z.string().min(1))
      .min(1, "Pick at least one person.")
      .max(MAX_SHARE_PEOPLE, `At most ${MAX_SHARE_PEOPLE} people at a time.`),
  }),
  z.object({ kind: z.literal("company"), companyId: z.string().min(1, "Pick a company.") }),
  z.object({ kind: z.literal("public") }),
]);
export type ShareTarget = z.infer<typeof shareTargetSchema>;

export const shareSchema = z.object({
  assetIds: z
    .array(z.string().min(1))
    .min(1, "Pick at least one item to share.")
    .max(MAX_SHARE_ASSETS, `At most ${MAX_SHARE_ASSETS} items at a time.`),
  target: shareTargetSchema,
  /** null = each asset's default. */
  mode: z.enum(CONTENT_MODES).nullable().default(null),
  /** null = each asset's default (then Settings → Content). */
  form: formConfigSchema.nullable().default(null),
  /** The last day the links work (India time), or null for no end. */
  expiresOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31.")
    .nullable()
    .default(null),
  pinVersion: z.boolean().default(false),
  note: z.string().trim().max(500, "Keep the note under 500 characters.").nullable().default(null),
  markStepDone: z.boolean().default(false),
});
export type ShareInput = z.input<typeof shareSchema>;
