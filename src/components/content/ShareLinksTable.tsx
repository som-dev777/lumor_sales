// Share links with their counts (F32 phases 3–4, D-072, D-075): the asset page's Shares tab and
// the Content shared cards on person and company pages. Counts leave out visits by signed-in reps
// and previews (PRD §7.3).
import Link from "next/link";
import { formatIst, toIstDate, todayIst } from "@/lib/time";
import { can, type Actor } from "@/lib/permissions";
import type { ShareLinkView } from "@/server/content/share";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { lastDayOf, NEXT_STEP_TEXT } from "./labels";
import { LinkActions } from "./LinkActions";
import styles from "./content.module.scss";

const minutes = (s: number) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);

export function ShareLinksTable({
  links,
  viewer,
  isDeck,
  showAsset = false,
  label = "Share links",
  empty = "Use Share to make a tracked link for a person, a company or anyone.",
}: {
  links: ShareLinkView[];
  viewer: Actor;
  isDeck: boolean;
  /** Person and company cards: an Asset column (links of several assets). */
  showAsset?: boolean;
  label?: string;
  empty?: string;
}) {
  if (links.length === 0) {
    return (
      <div className={styles.card}>
        <StatusMessage title="No links yet">
          <p className={styles.muted}>{empty}</p>
        </StatusMessage>
      </div>
    );
  }
  const today = todayIst();
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            {showAsset && <th>Asset</th>}
            <th>For</th>
            <th>Made</th>
            <th>Opens</th>
            <th>Viewers</th>
            <th>Identified</th>
            <th>{showAsset ? "Furthest" : isDeck ? "Furthest page" : "Furthest step"}</th>
            <th>Completed</th>
            <th>Rating</th>
            <th>Time</th>
            <th>Last opened</th>
            <th>Status</th>
            <th>Link</th>
          </tr>
        </thead>
        <tbody>
          {links.map((l) => {
            const who = l.personName
              ? `${l.personName}${l.companyName ? ` · ${l.companyName}` : ""}`
              : (l.companyName ?? "Anyone (public)");
            const expired = l.expired;
            const state = !l.isActive ? "Switched off" : expired ? "Expired" : "Active";
            const lastDay = l.expiresAt ? toIstDate(lastDayOf(l.expiresAt)) : null;
            return (
              <tr key={l.id} className={state !== "Active" ? styles.inactive : undefined}>
                {showAsset && (
                  <td>
                    <Link href={`/library/${l.assetCode}?tab=links`}>{l.assetCode}</Link>
                    <div className={styles.muted}>{l.assetTitle}</div>
                  </td>
                )}
                <td>
                  {who}
                  {l.note && <div className={styles.muted}>{l.note}</div>}
                </td>
                <td>
                  {formatIst(l.createdAt, "d MMM yyyy")}
                  {l.createdByName ? ` by ${l.createdByName}` : ""}
                </td>
                <td>{l.stats.opens}</td>
                <td>{l.stats.viewers}</td>
                <td>{l.stats.identified.length ? l.stats.identified.join(", ") : "–"}</td>
                <td>
                  {l.stats.maxStep
                    ? `${l.stats.maxStep}${l.stats.stepCount ? ` of ${l.stats.stepCount}` : ""}`
                    : "–"}
                </td>
                <td>{l.stats.completed ? "Yes" : "No"}</td>
                <td>
                  {l.stats.rating ? `${l.stats.rating}★` : "–"}
                  {l.stats.nextStep && (
                    <div className={styles.muted}>{NEXT_STEP_TEXT[l.stats.nextStep]}</div>
                  )}
                </td>
                <td>{l.stats.activeSeconds ? minutes(l.stats.activeSeconds) : "–"}</td>
                <td>{l.stats.lastOpenedAt ? formatIst(l.stats.lastOpenedAt) : "Not yet"}</td>
                <td className={styles.nowrap}>
                  {state}
                  {lastDay && l.isActive && (
                    <div className={styles.muted}>
                      {expired ? "Ended" : "Until"}{" "}
                      {formatIst(lastDayOf(l.expiresAt!), "d MMM yyyy")}
                    </div>
                  )}
                </td>
                <td>
                  <LinkActions
                    id={l.id}
                    url={l.url}
                    previewUrl={l.previewUrl}
                    active={l.isActive && !expired}
                    switchedOff={!l.isActive}
                    label={who}
                    lastDay={lastDay}
                    today={today}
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
