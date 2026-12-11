// The asset page's Responses tab (F32 phase 4, D-075): every end-screen answer, newest first,
// with the mobile number from the viewer form (D-074).
import Link from "next/link";
import { formatIst } from "@/lib/time";
import type { ResponseRow } from "@/server/content/insights";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { NEXT_STEP_TEXT } from "./labels";
import styles from "./content.module.scss";

export function ResponsesTable({
  rows,
  showAsset = false,
}: {
  rows: ResponseRow[];
  showAsset?: boolean;
}) {
  if (rows.length === 0) {
    return (
      <div className={styles.card}>
        <StatusMessage title="No answers yet">
          <p className={styles.muted}>
            Answers from the end screen show here. Your own visits and previews never count.
          </p>
        </StatusMessage>
      </div>
    );
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} aria-label="Responses">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Email</th>
            <th>Mobile</th>
            <th>Company</th>
            <th>Rating</th>
            <th>Main tool</th>
            <th>Features</th>
            <th>Anything else</th>
            <th>Next step</th>
            <th>{showAsset ? "Asset and link" : "Link for"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={styles.nowrap}>{formatIst(r.at)}</td>
              <td>
                {r.personId ? (
                  <Link href={`/people/${r.personId}`}>{r.personName}</Link>
                ) : (
                  (r.formName ?? "Anonymous")
                )}
                {r.personId && r.formName && r.formName !== r.personName && (
                  <div className={styles.muted}>Typed: {r.formName}</div>
                )}
              </td>
              <td>{r.email ?? "–"}</td>
              <td className={styles.nowrap}>
                {r.mobile ? <a href={`tel:${r.mobile}`}>{r.mobile}</a> : "–"}
              </td>
              <td>{r.company ?? "–"}</td>
              <td>{r.rating ? `${r.rating}★` : "–"}</td>
              <td>{r.mainTool ?? "–"}</td>
              <td>{r.features.length ? r.features.join(", ") : "–"}</td>
              <td>
                {[r.otherText, r.otherTools.length ? r.otherTools.join(", ") : null]
                  .filter(Boolean)
                  .join(" · ") || "–"}
              </td>
              <td>{r.nextStep ? NEXT_STEP_TEXT[r.nextStep] : "–"}</td>
              <td>
                {showAsset && (
                  <div>
                    <Link href={`/library/${r.assetCode}?tab=responses`}>{r.assetCode}</Link>
                  </div>
                )}
                {r.linkFor}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
