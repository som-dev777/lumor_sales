import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ExternalLink } from "lucide-react";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { AiPanel } from "@/components/ai/AiPanel";
import { PlanPanel } from "@/components/plans/PlanPanel";
import { Conversation, type ThreadView } from "@/components/conversation/Conversation";
import { ShareButton } from "@/components/content/ShareButton";
import { ContentSharedCard } from "@/components/content/ContentSharedCard";
import { listShareLinks } from "@/server/content/share";
import { DeletePersonButton } from "@/components/leads/DeletePersonButton";
import { DoneCheckingButton } from "@/components/leads/DoneCheckingButton";
import { MarkCustomerButton } from "@/components/leads/MarkCustomerButton";
import { PersonDialogButton } from "@/components/leads/PersonDialogButton";
import { QuickLogBar } from "@/components/leads/QuickLogBar";
import { StageBadge } from "@/components/leads/StageBadge";
import styles from "@/components/leads/leads.module.scss";
import { Alert } from "@/components/ui/Alert";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { getDb } from "@/lib/db/client";
import { profileHref } from "@/lib/linkedin";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatIst, formatIstDate, toIstLocal, todayIst } from "@/lib/time";
import { leadFormOptions } from "@/server/leads/options";
import { canLogOutreach, getPerson } from "@/server/leads/people";
import { situationOf, threadOf } from "@/server/conversation";
import { deskThread } from "@/server/ai/desk-thread";
import { describeSituation } from "@/server/ai/assist";
import { user } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { bookingLinksFor, bookingsOfPerson } from "@/server/calendar";
import { CopyField } from "@/components/ui/CopyField";
import { aiMode } from "@/server/ai/client";
import { currentStepAction, planState } from "@/server/plans/enrolment";
import { usablePlans } from "@/server/plans/plans";
import { appNow } from "@/lib/clock";
import { knowledgeFor } from "@/server/knowledge";
import { backlogOf, nextFollowUpFor } from "@/server/today";
import { AutoRefresh } from "@/components/shell/AutoRefresh";

export const metadata: Metadata = { title: "Person" };

export default function PersonPage({ params }: PageProps<"/people/[id]">) {
  return (
    <Suspense fallback={<StatusMessage title="Loading…" />}>
      <Person params={params} />
    </Suspense>
  );
}

async function Person({ params }: Pick<PageProps<"/people/[id]">, "params">) {
  const viewer = await requireUser();
  await connection();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const p = await getPerson(db, id);
  if (!p) notFound();
  const now = await appNow();
  const today = todayIst(now);
  const [thread, situation, options, knowledge, state, plans, desk, me] = await Promise.all([
    threadOf(db, id),
    situationOf(db, id, today),
    leadFormOptions(db),
    knowledgeFor(db, "P02"),
    planState(db, id, today),
    usablePlans(db, viewer),
    // The Outreach Desk thread in the AI panel (D-056); old AI chats show to their author.
    deskThread(db, viewer, id),
    db.select({ jobTitle: user.jobTitle }).from(user).where(eq(user.id, viewer.id)),
  ]);
  const [links, bookings, backlog, followUp, shared] = await Promise.all([
    canLogOutreach(viewer, p.ownerId) ? bookingLinksFor(db, viewer.id) : [],
    bookingsOfPerson(db, id),
    backlogOf(db, id, now),
    // The plan step and next follow-up shown at the top (D-060).
    nextFollowUpFor(db, p, state),
    // Content shared (F32 phase 4, D-075).
    listShareLinks(db, { personId: id, limit: 50 }),
  ]);
  const planLine = state
    ? `${state.plan.name} · ${
        state.allDone
          ? `all ${state.steps.length} steps done`
          : `step ${state.enrolment.currentStep} of ${state.steps.length}: ${state.taskName ?? state.channel}`
      }${
        state.enrolment.status === "Paused"
          ? " (paused)"
          : state.enrolment.waitingForAcceptance
            ? " · waiting for them to accept the request"
            : ""
      }`
    : null;
  const SUGGESTED: Partial<Record<string, string>> = {
    "Meeting done": "Meeting follow-up",
    Trial: "Trial",
    Paid: "Onboarding",
  };
  // The quick-log their plan's current step stands for ("Is this step N?"; shared with MCP, D-068).
  const stepAction = currentStepAction(state);
  const currentStep =
    state && stepAction ? { order: state.enrolment.currentStep, action: stepAction } : null;
  const mayEdit = canLogOutreach(viewer, p.ownerId);
  const firstName = p.fullName.split(/\s+/)[0];
  const items: ThreadView[] = thread.map((i) => ({
    id: i.id,
    side: i.side,
    when: formatIst(i.at),
    who: i.side === "them" ? p.fullName : i.userId === viewer.id ? "You" : (i.userName ?? "System"),
    type: i.type,
    channel: i.channel,
    content: i.content,
    replyType: i.replyType,
    step: i.side === "me" ? i.planStepOrder : null,
  }));

  const fact = (label: string, value: React.ReactNode) => (
    <div>
      <dt>{label}</dt>
      <dd>{value ?? "—"}</dd>
    </div>
  );

  return (
    <>
      {/* Coming back after working on Today shows the latest (D-055). */}
      <AutoRefresh everyMs={0} />
      <p className={styles.muted}>
        <Link href="/people">← People</Link>
      </p>
      {p.reviewNote && (
        <div className={styles.reviewBanner}>
          <Alert tone="warning">
            {p.reviewNote}. They were added automatically: check the company, persona and details.
          </Alert>
          {mayEdit && <DoneCheckingButton personId={p.id} />}
        </div>
      )}
      <section className={styles.detailHeader} aria-label={p.fullName}>
        <div className={styles.detailMain}>
          <h1 className={styles.detailTitle}>
            {p.fullName}{" "}
            {backlog && (
              <span
                className={styles.backlogBadge}
                title={`${backlog.what} · due ${formatIstDate(backlog.dueDate)}`}
              >
                Backlog · {backlog.daysLate} day{backlog.daysLate === 1 ? "" : "s"}
              </span>
            )}
          </h1>
          <p className={styles.muted}>
            {p.title ?? "No title"}
            {p.companyName && (
              <>
                {" · "}
                <Link href={`/companies/${p.companyId}`}>{p.companyName}</Link>
              </>
            )}
          </p>
          <div className={styles.nextUp} role="group" aria-label="Plan and next follow-up">
            <div>
              <span className={styles.nextUpLabel}>Next follow-up</span>
              <span>
                {followUp ? (
                  <>
                    <strong>{formatIstDate(followUp.date)}</strong> · {followUp.what}
                    {followUp.source === "own" && state?.enrolment.status === "Active" && (
                      <span className={styles.muted}>
                        {` (your date for ${firstName}, ahead of the plan${followUp.planDate ? `'s ${formatIstDate(followUp.planDate, "d MMM")}` : ""})`}
                      </span>
                    )}
                  </>
                ) : (
                  "None set"
                )}
              </span>
            </div>
            <div>
              <span className={styles.nextUpLabel}>Plan</span>
              <span>{planLine ?? "Not on a plan"}</span>
            </div>
          </div>
          <dl className={styles.facts}>
            {fact("Stage", <StageBadge stage={p.stage} />)}
            {fact("Persona", p.personaName)}
            {fact("Level", p.level)}
            {fact("Office", p.officeName)}
            {fact("Owner", p.ownerName)}
            {fact("Added by", p.addedByName)}
            {fact("Market", p.market)}
            {p.currentTool && fact("Current tool", p.currentTool)}
            {(p.phone || p.email) &&
              fact("Contact", [p.phone, p.email].filter(Boolean).join(" · "))}
            {p.doNotContact &&
              fact(
                "Do not contact",
                `${p.dncReason ?? "Yes"}${p.dncDate ? ` (since ${formatIstDate(p.dncDate)})` : ""}`,
              )}
            {p.stage === "Lost" && fact("Lost reason", p.lostReason)}
          </dl>
        </div>
        <div className={styles.headerActions}>
          {p.linkedinUrl && (
            <a
              href={profileHref(p.linkedinUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.linkButton}
            >
              <ExternalLink size={16} aria-hidden />
              LinkedIn
            </a>
          )}
          {p.salesNavUrl && (
            <a
              href={profileHref(p.salesNavUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.linkButton}
            >
              <ExternalLink size={16} aria-hidden />
              Sales Navigator
            </a>
          )}
          {mayEdit ? (
            <PersonDialogButton
              personId={p.id}
              options={options}
              canChooseOwner={can(viewer, "lead.reassign")}
              defaults={{
                fullName: p.fullName,
                title: p.title ?? "",
                linkedinUrl: p.linkedinUrl ?? "",
                salesNavUrl: p.salesNavUrl ?? "",
                companyName: p.companyName ?? "",
                officeId: p.officeId ?? "",
                personaId: p.personaId ?? "",
                level: p.level ?? "",
                accountFilterId: p.accountFilterId ?? "",
                market: p.market ?? "",
                ownerId: p.ownerId,
                stage: p.stage,
                lostReason: p.lostReason ?? "",
                openerTemplateId: p.openerTemplateId ?? "",
                nextAction: p.nextAction ?? "",
                nextActionDate: p.nextActionDate ?? "",
                notes: p.notes ?? "",
                phone: p.phone ?? "",
                email: p.email ?? "",
                seniority: p.seniority ?? "",
                doNotContact: p.doNotContact,
                dncReason: p.dncReason ?? "",
              }}
            />
          ) : null}
          {can(viewer, "content.share") && (
            <ShareButton
              share={{
                kind: "people",
                people: [{ id: p.id, name: p.fullName }],
                companyId: p.companyId,
              }}
            />
          )}
          {can(viewer, "lead.delete") && <DeletePersonButton personId={p.id} name={p.fullName} />}
          {!mayEdit && (
            <p className={styles.claimed}>
              This lead is claimed by {p.ownerName ?? "someone else"}. You can add notes.
            </p>
          )}
        </div>
      </section>

      {mayEdit && p.converted && p.companyId && p.companyStatus !== "Customer" && (
        <div className={styles.customerPrompt}>
          <Alert tone="info">
            {p.fullName} is converted. Mark {p.companyName} as a customer too?
          </Alert>
          <MarkCustomerButton
            companyId={p.companyId}
            companyName={p.companyName ?? "the company"}
            today={todayIst()}
          />
        </div>
      )}

      {mayEdit && (
        <PlanPanel
          key={
            state
              ? `${state.enrolment.id}-${state.enrolment.currentStep}-${state.enrolment.status}-${state.enrolment.nextDueDate}`
              : "none"
          }
          personId={p.id}
          personName={p.fullName}
          email={p.email}
          usablePlans={plans}
          suggestedType={SUGGESTED[p.stage] ?? null}
          nurtureUntil={p.nurtureUntil}
          nurtureEnded={p.nurtureUntil !== null && p.nurtureUntil <= today}
          today={today}
          plan={
            state
              ? {
                  planName: state.plan.name,
                  planType: state.plan.planType,
                  version: state.enrolment.version,
                  status: state.enrolment.status as "Active" | "Paused",
                  stepOrder: state.enrolment.currentStep,
                  stepCount: state.steps.length,
                  channel: state.channel,
                  message: state.message,
                  script: state.step?.script ?? null,
                  nextDueDate: state.enrolment.nextDueDate,
                  nextDueLabel: state.enrolment.nextDueDate
                    ? formatIstDate(state.enrolment.nextDueDate)
                    : null,
                  overdue: state.overdue,
                  dueToday: state.dueToday,
                  waiting: state.enrolment.waitingForAcceptance,
                  withdrawDue: state.withdrawDue,
                  finished: state.finished,
                  timeUp: Boolean(state.step) && state.finished,
                  allDone: state.allDone,
                  ownDateLabel:
                    followUp?.source === "own" && state.enrolment.status === "Active"
                      ? formatIstDate(followUp.date)
                      : null,
                }
              : null
          }
        />
      )}

      {mayEdit && (
        <QuickLogBar
          personId={p.id}
          templates={options.templates}
          today={today}
          currentStep={currentStep}
        />
      )}

      {mayEdit && (
        <AiPanel
          personId={p.id}
          status={aiMode() === "off" ? "off" : knowledge ? "ready" : "no-knowledge"}
          firstName={firstName}
          items={desk}
          brief={p.brief ?? null}
          askTitle={!me[0]?.jobTitle}
          today={today}
          situation={describeSituation(situation, firstName)}
        />
      )}

      <div className={styles.columns}>
        <Conversation
          personId={p.id}
          firstName={firstName}
          items={items}
          canLog={mayEdit}
          now={toIstLocal(now)}
          currentStep={currentStep}
          onPlan={state?.enrolment.status === "Active"}
          defaultChannel={
            situation.lastChannel && situation.lastChannel !== "In person"
              ? situation.lastChannel
              : "LinkedIn"
          }
        />
        <div>
          <ContentSharedCard
            links={shared}
            viewer={viewer}
            className={styles.panel}
            titleClassName={styles.panelTitle}
          />
          {(links.length > 0 || bookings.length > 0) && (
            <section className={styles.panel} aria-label="Meetings">
              <h2 className={styles.panelTitle}>Meetings</h2>
              {bookings.length > 0 && (
                <ul className={styles.bookingList}>
                  {bookings.map((b) => (
                    <li key={b.id}>
                      {formatIst(b.startsAt, "EEE d MMM, h:mm aaa")} · {b.meetingTypeName} with{" "}
                      {b.hostName}
                      {b.status === "Cancelled" && " (cancelled)"}
                    </li>
                  ))}
                </ul>
              )}
              {links.map((l) => (
                <CopyField key={l.link} label={`${l.name} (${l.durationMin} min)`} value={l.link} />
              ))}
              {links.length > 0 && (
                <p className={styles.muted}>Paste a booking link into your message.</p>
              )}
            </section>
          )}
          {p.research && (
            // Saved by Claude through the MCP connector (F31).
            <section className={styles.panel} aria-label="Research">
              <h2 className={styles.panelTitle}>Research</h2>
              <p className={styles.muted}>
                {[
                  p.research.tool && `Tool: ${p.research.tool}`,
                  p.research.confidence && `${p.research.confidence} confidence`,
                  p.research.pillar && `Pillar: ${p.research.pillar}`,
                  p.research.researched_at &&
                    `researched ${formatIst(new Date(p.research.researched_at), "d MMM yyyy")}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {p.research.summary && <p className={styles.eventBody}>{p.research.summary}</p>}
              {p.research.pain_points.length > 0 && (
                <>
                  <h3 className={styles.panelTitle}>Pain points</h3>
                  <ul className={styles.bookingList}>
                    {p.research.pain_points.map((pp, i) => (
                      <li key={i}>
                        {pp.text}
                        {pp.source_url && (
                          <>
                            {" "}
                            <a href={pp.source_url} target="_blank" rel="noreferrer">
                              source
                            </a>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {p.research.signals.length > 0 && (
                <>
                  <h3 className={styles.panelTitle}>Signals</h3>
                  <ul className={styles.bookingList}>
                    {p.research.signals.map((sg, i) => (
                      <li key={i}>
                        {sg.url ? (
                          <a href={sg.url} target="_blank" rel="noreferrer">
                            {sg.text}
                          </a>
                        ) : (
                          sg.text
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {p.research.opener && (
                <>
                  <h3 className={styles.panelTitle}>Opener</h3>
                  <p className={styles.eventBody}>{p.research.opener}</p>
                </>
              )}
            </section>
          )}
          {p.notes && (
            <section className={styles.panel}>
              <h2 className={styles.panelTitle}>Notes</h2>
              <p className={styles.eventBody}>{p.notes}</p>
            </section>
          )}
          <section className={styles.panel}>
            <Suspense fallback={<StatusMessage title="Loading history…" />}>
              <ChangeHistory entityType="Person" recordId={p.id} />
            </Suspense>
          </section>
        </div>
      </div>
    </>
  );
}
