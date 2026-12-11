// Content Library → Demo leads (F32 phase 3, PRD §7.4 and §8.6, D-072): form entries on share
// links whose email matched no one. Promote, Link or Dismiss; a possible duplicate (same name,
// another email) is shown, never merged.
import { showMobile } from "@/lib/content-form";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/components/content/content.module.scss";
import { LeadActions } from "@/components/content/LeadActions";
import { PageHeader } from "@/components/shell/PageHeader";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { getDb } from "@/lib/db/client";
import { DEMO_LEAD_STATUSES, type DemoLeadStatus } from "@/lib/db/enums";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import { listDemoLeads } from "@/server/content/leads";
import { previewTargets } from "@/server/content/viewer";

export const metadata: Metadata = { title: "Demo leads" };

const LABEL: Record<DemoLeadStatus | "all", string> = {
  new: "New",
  promoted: "Promoted",
  linked: "Linked",
  dismissed: "Dismissed",
  all: "All",
};

export default function DemoLeadsPage({ searchParams }: PageProps<"/library/leads">) {
  return (
    <>
      <p className={styles.muted}>
        <Link href="/library">← Content Library</Link>
      </p>
      <PageHeader
        title="Demo leads"
        description="People who filled in a share link's form with an email that isn't in Sales Hub yet. Make them a person, link them to someone, or dismiss them."
      />
      <Suspense fallback={<StatusMessage title="Loading…" />}>
        <Leads searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Leads({ searchParams }: Pick<PageProps<"/library/leads">, "searchParams">) {
  await requireUser();
  const sp = await searchParams;
  const raw = typeof sp.status === "string" ? sp.status : "new";
  const status = ([...DEMO_LEAD_STATUSES, "all"] as string[]).includes(raw)
    ? (raw as DemoLeadStatus | "all")
    : "new";
  const db = getDb();
  const [leads, targets] = await Promise.all([
    listDemoLeads(db, { status }),
    status === "new" ? previewTargets(db) : Promise.resolve({ people: [], companies: [] }),
  ]);
  const people = targets.people.map((p) => ({
    id: p.id,
    label: p.company ? `${p.name} · ${p.company}` : p.name,
  }));

  return (
    <>
      <nav className={styles.tabs} aria-label="Lead status">
        {(["new", "promoted", "linked", "dismissed", "all"] as const).map((s) => (
          <Link
            key={s}
            href={`/library/leads?status=${s}`}
            className={s === status ? styles.tabActive : styles.tab}
            aria-current={s === status ? "page" : undefined}
          >
            {LABEL[s]}
          </Link>
        ))}
      </nav>
      {leads.length === 0 ? (
        <div className={styles.card}>
          <StatusMessage title={status === "new" ? "No new Demo leads" : "Nothing here"}>
            <p className={styles.muted}>
              When someone fills in a link&apos;s form with an email that isn&apos;t in Sales Hub,
              they appear here.
            </p>
          </StatusMessage>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table} aria-label="Demo leads">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Mobile</th>
                <th>Company</th>
                <th>From</th>
                <th>When</th>
                <th>{status === "new" ? "Actions" : "Status"}</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.name ?? "–"}
                    {l.possibleDuplicate && (
                      <div className={styles.dupe}>
                        Possible duplicate:{" "}
                        <Link href={`/people/${l.possibleDuplicate.id}`}>
                          {l.possibleDuplicate.name}
                        </Link>{" "}
                        (same name, other email)
                      </div>
                    )}
                  </td>
                  <td>{l.email}</td>
                  <td>{showMobile(l.mobile) ?? "–"}</td>
                  <td>{l.company ?? "–"}</td>
                  <td>
                    <Link href={`/library/${l.assetCode}?tab=links`}>{l.assetCode}</Link>{" "}
                    {l.assetTitle}
                  </td>
                  <td>{formatIst(l.createdAt)}</td>
                  <td>
                    {l.status === "new" ? (
                      <LeadActions
                        lead={{
                          id: l.id,
                          name: l.name,
                          email: l.email,
                          company: l.company,
                          suggestedCompany: l.suggestedCompany?.name ?? null,
                          possibleDuplicateId: l.possibleDuplicate?.id ?? null,
                        }}
                        people={people}
                      />
                    ) : (
                      <>
                        {LABEL[l.status]}
                        {l.person && (
                          <>
                            {": "}
                            <Link href={`/people/${l.person.id}`}>{l.person.name}</Link>
                          </>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
