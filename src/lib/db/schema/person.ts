import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  CURRENT_TOOLS,
  LEVELS,
  LOST_REASONS,
  SENIORITIES,
  STAGES,
  TEMPLATE_VERSIONS,
  type CurrentTool,
} from "../enums";
import { baseColumns, flag, oneOf, oneOfOrNull, timestamp } from "./_shared";
import { accountFilter } from "./account-filter";
import { user } from "./auth";
import { company, companyOffice } from "./company";
import { persona } from "./persona";
import { template } from "./template";

/** Claude's research on a person (F31). Stored as JSON. */
export type PersonResearch = {
  tool: CurrentTool | null;
  confidence: "High" | "Medium" | "Low" | null;
  summary: string | null;
  pain_points: { text: string; source_url: string | null }[];
  pillar: string | null;
  signals: { text: string; url: string | null }[];
  opener: string | null;
  researched_at: string | null;
};

export const person = sqliteTable(
  "person",
  {
    ...baseColumns(() => user.id),
    fullName: text("full_name").notNull(),
    title: text("title"),
    // Public profile link (linkedin.com/in/…), as pasted. Optional when there's an email (D-043).
    linkedinUrl: text("linkedin_url"),
    // Set by the server (F02 normalisation); the duplicate check relies on it being unique.
    linkedinUrlNormalised: text("linkedin_url_normalised").unique(),
    salesNavUrl: text("sales_nav_url"),
    companyId: text("company_id").references(() => company.id, { onDelete: "restrict" }),
    // F28 (D-054): the office they work from, one of their company's offices.
    officeId: text("office_id").references(() => companyOffice.id, { onDelete: "restrict" }),
    personaId: text("persona_id").references(() => persona.id, { onDelete: "restrict" }),
    level: text("level", { enum: LEVELS }),
    accountFilterId: text("account_filter_id").references(() => accountFilter.id, {
      onDelete: "restrict",
    }),
    market: text("market"),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    stage: text("stage", { enum: STAGES }).notNull().default("Prospect"),
    openerTemplateId: text("opener_template_id").references(() => template.id, {
      onDelete: "restrict",
    }),
    openerTemplateVersion: text("opener_template_version", { enum: TEMPLATE_VERSIONS }),
    nextAction: text("next_action"),
    // Plain IST date, YYYY-MM-DD.
    nextActionDate: text("next_action_date"),
    // When the rep last set or changed the next action or its date (D-055). Anything logged
    // after this, on or after the date, counts as doing it: it leaves Today and the backlog.
    nextActionSetAt: timestamp("next_action_set_at"),
    // Hidden from Today until this IST date (F08 "Snooze to tomorrow").
    snoozedUntil: text("snoozed_until"),
    // Remove on Today (D-054): when the rep removed the follow-up. Keeps them off the
    // follow-up lists until something new happens.
    followUpRemovedAt: timestamp("follow_up_removed_at"),
    lostReason: text("lost_reason", { enum: LOST_REASONS }),
    converted: flag("converted").notNull().default(false),
    convertedDate: text("converted_date"),
    notes: text("notes"),
    // v2 (R7): contact details, Do not contact, seniority, Nurture and reply deadline.
    phone: text("phone"),
    email: text("email"),
    seniority: text("seniority", { enum: SENIORITIES }),
    doNotContact: flag("do_not_contact").notNull().default(false),
    dncReason: text("dnc_reason"),
    // Plain IST dates, YYYY-MM-DD.
    dncDate: text("dnc_date"),
    nurtureUntil: text("nurture_until"),
    awaitingReplyUntil: text("awaiting_reply_until"),
    // Nudges sent since the last reply (F18: at most 2, then close the loop).
    nudgeCount: integer("nudge_count").notNull().default(0),
    // "From the booking page: check details" on people created from a booking (D-043).
    reviewNote: text("review_note"),
    // "Who they are" on the Outreach Desk (D-056).
    brief: text("brief"),
    // F31: the survey tool they use today, and Claude's research (D-067).
    currentTool: text("current_tool", { enum: CURRENT_TOOLS }),
    research: text("research", { mode: "json" }).$type<PersonResearch>(),
    // The id this person had in the Outreach Desk artifact (one-time import).
    externalRef: text("external_ref"),
    // Idempotency key from the MCP client (unique per creator).
    clientRef: text("client_ref"),
  },
  (t) => [
    check(
      "person_linkedin_url_check",
      sql`${t.linkedinUrl} IS NULL OR ${t.linkedinUrl} LIKE '%linkedin.com/in/%'`,
    ),
    // A LinkedIn profile or an email (D-043).
    check("person_contact_check", sql`${t.linkedinUrl} IS NOT NULL OR ${t.email} IS NOT NULL`),
    index("person_email_idx").on(t.email),
    check("person_level_check", oneOfOrNull("level", LEVELS)),
    check("person_stage_check", oneOf("stage", STAGES)),
    check("person_opener_version_check", oneOfOrNull("opener_template_version", TEMPLATE_VERSIONS)),
    check("person_lost_reason_check", oneOfOrNull("lost_reason", LOST_REASONS)),
    // PRD: a lost reason is required when the stage is Lost.
    check("person_lost_needs_reason", sql`${t.stage} <> 'Lost' OR ${t.lostReason} IS NOT NULL`),
    check("person_converted_check", sql`${t.converted} IN (0, 1)`),
    check("person_seniority_check", oneOfOrNull("seniority", SENIORITIES)),
    check("person_dnc_check", sql`${t.doNotContact} IN (0, 1)`),
    index("person_owner_idx").on(t.ownerId),
    index("person_stage_idx").on(t.stage),
    index("person_next_action_date_idx").on(t.nextActionDate),
    index("person_office_idx").on(t.officeId),
    index("person_company_idx").on(t.companyId),
    index("person_persona_idx").on(t.personaId),
    // current_tool's allowed values are a column CHECK added in drizzle/0025 (a table CHECK
    // here would make drizzle-kit rebuild the table).
    uniqueIndex("person_external_ref_unique").on(t.externalRef),
    uniqueIndex("person_client_ref_unique").on(t.createdBy, t.clientRef),
    index("person_updated_at_idx").on(t.updatedAt),
  ],
);
