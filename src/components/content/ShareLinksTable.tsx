// The asset page's Share links tab (F32 phase 3, D-072): every link with who it's for, who made
// it, and its counts. Counts leave out visits by signed-in reps and previews (PRD §7.3).
// Phase 4 adds the funnel, ratings and answers.
import { formatIst } from "@/lib/time";
import { can, type Actor } from "@/lib/permissions";
import type { ShareLinkView } from "@/server/content/share";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { LinkActions } from "./LinkActions";
import styles from "./content.module.scss";

const minutes = (s: number) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);

export function ShareLinksTable({
  links,
  viewer,
  isDeck,
}: {
  links: ShareLinkView[];
  viewer: Actor;
  isDeck: boolean;
}) {
  if (links.length === 0) {
    return (
      <div className={styles.card}>
        <StatusMessage title="No links yet">
          <p className={styles.muted}>
            Use Share to make a tracked link for a person, a company or anyone.
          </p>
        </StatusMessage>
      </div>
    );
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} aria-label="Share links">
        <thead>
          <tr>
            <th>For</th>
            <th>Made</th>
            <th>Opens</th>
            <th>Viewers</th>
            <th>{isDeck ? "Furthest page" : "Furthest step"}</th>
            <th>Completed</th>
            <th>Time</th>
            <th>Last opened</th>
            <th>Link</th>
          </tr>
        </thead>
        <tbody>
          {links.map((l) => {
            const who = l.personName
              ? `${l.personName}${l.companyName ? ` · ${l.companyName}` : ""}`
              : (l.companyName ?? "Anyone (public)");
            const expired = l.expired;
            const state = !l.isActive ? "Switched off" : expired ? "Expired" : null;
            return (
              <tr key={l.id} className={state ? styles.inactive : undefined}>
                <td>
                  {who}
                  {l.note && <div className={styles.muted}>{l.note}</div>}
                </td>
                <td>
                  {formatIst(l.createdAt, "d MMM yyyy")}
                  {l.createdByName ? ` by ${l.createdByName}` : ""}
                  {l.expiresAt && !expired && (
                    <div className={styles.muted}>Until {formatIst(l.expiresAt, "d MMM yyyy")}</div>
                  )}
                </td>
                <td>{l.stats.opens}</td>
                <td>{l.stats.viewers}</td>
                <td>
                  {l.stats.maxStep
                    ? `${l.stats.maxStep}${l.stats.stepCount ? ` of ${l.stats.stepCount}` : ""}`
                    : "–"}
                </td>
                <td>{l.stats.completed ? "Yes" : "No"}</td>
                <td>{l.stats.activeSeconds ? minutes(l.stats.activeSeconds) : "–"}</td>
                <td>{l.stats.lastOpenedAt ? formatIst(l.stats.lastOpenedAt) : "Not yet"}</td>
                <td>
                  {state && <div>{state}</div>}
                  <LinkActions
                    id={l.id}
                    url={l.url}
                    previewUrl={l.previewUrl}
                    active={l.isActive && !expired}
                    label={who}
                    canSwitchOff={
                      Boolean(l.createdById) &&
                      can(viewer, "content.link", { ownerId: l.createdById ?? "" })
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
