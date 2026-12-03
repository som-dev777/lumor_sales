import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { accountFilter } from "./account-filter";
import { baseColumns } from "./_shared";
import { user } from "./auth";
import { persona } from "./persona";

// A rep's new-outreach target for one day (D-068): how many people, and the persona and
// account filter to work on. My tasks uses it instead of the Playbook default for that day.
export const outreachTarget = sqliteTable(
  "outreach_target",
  {
    ...baseColumns(() => user.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    // Plain IST date, YYYY-MM-DD.
    day: text("day").notNull(),
    target: integer("target").notNull(),
    personaId: text("persona_id").references(() => persona.id, { onDelete: "set null" }),
    accountFilterId: text("account_filter_id").references(() => accountFilter.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("outreach_target_user_day_idx").on(t.userId, t.day),
    check("outreach_target_target_check", sql`${t.target} BETWEEN 0 AND 500`),
  ],
);
