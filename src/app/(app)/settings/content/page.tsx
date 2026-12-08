import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { ContentSettingsForm } from "@/components/content/ContentSettingsForm";
import styles from "@/components/content/content.module.scss";
import { describeForm, MODE_LABEL } from "@/components/content/labels";
import { PageHeader } from "@/components/shell/PageHeader";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import { getContentSettings } from "@/server/content/settings";

export const metadata: Metadata = { title: "Content settings" };

export default function ContentSettingsPage() {
  return (
    <>
      <p className={styles.muted}>
        <Link href="/settings">← Settings</Link>
      </p>
      <PageHeader
        title="Content"
        description="Settings for the Content Library's shared links: links, end screen questions and defaults."
      />
      <Suspense fallback={<StatusMessage title="Loading…" />}>
        <Settings />
      </Suspense>
    </>
  );
}

/** The test files (F32): built by npm run content:fixture into public/content-fixtures/. */
const TEST_FILES = [
  ["DEMO-000_v1.zip", "Valid test package: 3 screens, 2 chapters, 5 steps. Create DEMO-000 first."],
  ["DEMO-000_broken.zip", "The same with 4 mistakes, to see the error list."],
  ["sample-deck.pdf", "A 2-page PDF for a test deck."],
] as const;

async function Settings() {
  const viewer = await requireUser();
  const s = await getContentSettings(getDb(), viewer);
  const canEdit = can(viewer, "content.manage");
  return (
    <>
      <section className={styles.card} aria-label="Content settings">
        {s.updatedByLabel && (
          <p className={styles.muted}>
            Last changed {formatIst(s.updatedAt)} by {s.updatedByLabel}
          </p>
        )}
        {canEdit ? (
          <ContentSettingsForm
            initial={{
              privacyPolicyUrl: s.privacyPolicyUrl,
              bookingUrl: s.bookingUrl,
              toolOptions: s.toolOptions,
              featureOptions: s.featureOptions,
              otherToolOptions: s.otherToolOptions,
              defaultFormConfig: s.defaultFormConfig,
              defaultMode: s.defaultMode,
            }}
          />
        ) : (
          <dl className={styles.details}>
            <dt>Privacy policy URL</dt>
            <dd>{s.privacyPolicyUrl ?? "not set yet"}</dd>
            <dt>Booking URL</dt>
            <dd>{s.bookingUrl ?? "not set yet"}</dd>
            <dt>Q2 tools</dt>
            <dd>{s.toolOptions.join(", ")}</dd>
            <dt>Q3 features</dt>
            <dd>{s.featureOptions.join(", ")}</dd>
            <dt>Q4 extra options</dt>
            <dd>{s.otherToolOptions.join(", ") || "—"}</dd>
            <dt>Default form</dt>
            <dd>{describeForm(s.defaultFormConfig)}</dd>
            <dt>Default mode</dt>
            <dd>{MODE_LABEL[s.defaultMode]}</dd>
          </dl>
        )}
      </section>
      {canEdit && (
        <section className={styles.card} aria-label="Test files">
          <h2 className={styles.sectionTitle}>Test files</h2>
          <p className={styles.muted}>For checking the Content Library. Download, then upload.</p>
          <ul>
            {TEST_FILES.map(([name, what]) => (
              <li key={name}>
                <a href={`/content-fixtures/${name}`} download>
                  {name}
                </a>{" "}
                <span className={styles.muted}>{what}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={styles.card} aria-label="Change history">
        <ChangeHistory entityType="Content settings" recordId="1" />
      </section>
    </>
  );
}
