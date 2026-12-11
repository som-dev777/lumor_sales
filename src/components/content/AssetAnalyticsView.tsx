// The asset page's Analytics tab (F32 phase 4, D-075, PRD §8.2): visits that count only.
import type { AssetAnalytics, Split } from "@/server/content/insights";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { Bar } from "./Bar";
import { NEXT_STEP_TEXT } from "./labels";
import styles from "./content.module.scss";

const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const duration = (s: number | null) =>
  s === null ? "–" : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;

function Bars({ title, rows, total }: { title: string; rows: Split; total: number }) {
  return (
    <section className={styles.card} aria-label={title}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {rows.length === 0 ? (
        <p className={styles.muted}>No answers yet.</p>
      ) : (
        <ul className={styles.bars}>
          {rows.map((r) => (
            <li key={r.label}>
              <span>{r.label}</span>
              <Bar share={total ? r.count / total : 0} />
              <span className={styles.barCount}>{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AssetAnalyticsView({ a }: { a: AssetAnalytics }) {
  const isDeck = a.type === "deck";
  const unit = isDeck ? "Page" : "Step";
  if (a.opens === 0) {
    return (
      <div className={styles.card}>
        <StatusMessage title="No visits yet">
          <p className={styles.muted}>
            Numbers show here once someone opens a link to this {isDeck ? "deck" : "asset"}. Your
            own visits and previews never count.
          </p>
        </StatusMessage>
      </div>
    );
  }
  const first = a.funnel.steps[0]?.viewers ?? 0;
  return (
    <>
      <div className={styles.summary} aria-label="Totals">
        {[
          ["Links", a.links],
          ["Opens", a.opens],
          ["Viewers", a.viewers],
          ["Completion rate", pct(a.completionRate)],
          ["Average time per visit", duration(a.averageSeconds)],
          ...(isDeck ? [["Downloads", a.downloads] as const] : []),
          ["Average rating", a.averageRating === null ? "–" : `${a.averageRating}★`],
        ].map(([label, value]) => (
          <div key={label} className={styles.stat}>
            <span className={styles.statValue}>{value}</span>
            <span className={styles.statLabel}>{label}</span>
          </div>
        ))}
      </div>

      <section className={styles.card} aria-label={isDeck ? "Pages reached" : "Step funnel"}>
        <h2 className={styles.sectionTitle}>{isDeck ? "Pages reached" : "Step funnel"}</h2>
        <p className={styles.muted}>
          Viewers who reached each {unit.toLowerCase()} (each viewer&rsquo;s furthest, across their
          visits).
          {a.funnel.biggestDropAt &&
            ` The biggest drop is before ${unit.toLowerCase()} ${a.funnel.biggestDropAt}.`}
        </p>
        <ul className={styles.bars}>
          {a.funnel.steps.map((s) => (
            <li key={s.step}>
              <span>
                {unit} {s.step}
                {s.step === a.funnel.biggestDropAt && " · biggest drop"}
              </span>
              <Bar
                share={first ? s.viewers / first : 0}
                strong={s.step === a.funnel.biggestDropAt}
              />
              <span className={styles.barCount}>
                {s.viewers}
                {s.drop > 0 ? ` (−${s.drop})` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className={styles.analyticsGrid}>
        {!isDeck && <Bars title="Mode" rows={a.modes} total={a.opens} />}
        <Bars title="Device" rows={a.devices} total={a.opens} />
        <Bars
          title="Ratings"
          rows={a.ratings.map((r) => ({ label: `${r.stars}★`, count: r.count }))}
          total={a.ratings.reduce((n, r) => n + r.count, 0)}
        />
        <Bars
          title="Next step"
          rows={a.nextSteps.map((r) => ({ label: NEXT_STEP_TEXT[r.step], count: r.count }))}
          total={a.responses}
        />
        <Bars title="Main research tool" rows={a.tools} total={a.responses} />
        <Bars title="Most useful features" rows={a.features} total={a.responses} />
      </div>
    </>
  );
}
