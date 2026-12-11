// "Content shared" on the person and company pages (F32 phase 4, D-075; owner's decision 5: a
// card). Each link with its counts; visits by signed-in reps and previews never count.
import Link from "next/link";
import { can, type Actor } from "@/lib/permissions";
import { formatIst } from "@/lib/time";
import type { ShareLinkView } from "@/server/content/share";
import { NEXT_STEP_TEXT } from "./labels";
import { LinkActions } from "./LinkActions";
import styles from "./content.module.scss";

export function ContentSharedCard({
  links,
  viewer,
  showFor = false,
  className,
  titleClassName,
}: {
  links: ShareLinkView[];
  viewer: Actor;
  /** On a company: who each link was made for. */
  showFor?: boolean;
  className: string;
  titleClassName: string;
}) {
  return (
    <section className={className} aria-label="Content shared">
      <h2 className={titleClassName}>Content shared ({links.length})</h2>
      {links.length === 0 ? (
        <p className={styles.muted}>Nothing shared yet. Use Share to send a tracked link.</p>
      ) : (
        <ul className={styles.sharedList}>
          {links.map((l) => {
            const s = l.stats;
            const unit = l.assetType === "deck" ? "page" : "step";
            const who = l.personName ?? l.companyName ?? "Anyone (public)";
            const state = !l.isActive ? "Switched off" : l.expired ? "Expired" : null;
            return (
              <li key={l.id} className={styles.sharedItem} aria-label={`${l.assetCode} for ${who}`}>
                <Link href={`/library/${l.assetCode}?tab=links`} className={styles.itemTitle}>
                  {l.assetCode} · {l.assetTitle}
                </Link>
                <span className={styles.muted}>
                  Shared {formatIst(l.createdAt, "d MMM yyyy")}
                  {l.createdByName ? ` by ${l.createdByName}` : ""}
                  {showFor ? ` · for ${who}` : ""}
                  {state ? ` · ${state}` : ""}
                </span>
                <span>
                  {s.opens === 0
                    ? "Not opened yet"
                    : [
                        `${s.opens} ${s.opens === 1 ? "open" : "opens"}`,
                        `${s.viewers} ${s.viewers === 1 ? "viewer" : "viewers"}`,
                        s.maxStep
                          ? `${unit} ${s.maxStep}${s.stepCount ? ` of ${s.stepCount}` : ""}`
                          : null,
                        s.completed ? "Completed" : null,
                        s.rating ? `${s.rating}★` : null,
                        s.nextStep ? `Next: ${NEXT_STEP_TEXT[s.nextStep]}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
                {s.identified.length > 0 && (
                  <span className={styles.muted}>Viewed by {s.identified.join(", ")}</span>
                )}
                {s.lastOpenedAt && (
                  <span className={styles.muted}>Last opened {formatIst(s.lastOpenedAt)}</span>
                )}
                <LinkActions
                  id={l.id}
                  url={l.url}
                  previewUrl={l.previewUrl}
                  active={l.isActive && !l.expired}
                  switchedOff={!l.isActive}
                  label={who}
                  canSwitchOff={
                    Boolean(l.createdById) &&
                    can(viewer, "content.link", { ownerId: l.createdById ?? "" })
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
