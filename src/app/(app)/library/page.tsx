import type { Metadata } from "next";
import Link from "next/link";
import { PlayCircle, UserPlus } from "lucide-react";
import { Suspense } from "react";
import { AssetDialogButton } from "@/components/content/AssetDialogButton";
import styles from "@/components/content/content.module.scss";
import {
  fileUrl,
  LIBRARY_TABS,
  scopeLabel,
  STATUS_LABEL,
  STATUS_TONE,
  VIDEO_STATUS_LABEL,
  type LibraryTab,
} from "@/components/content/labels";
import { FilterBar } from "@/components/leads/FilterBar";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { appNow } from "@/lib/clock";
import { getDb } from "@/lib/db/client";
import { CONTENT_STATUSES, CONTENT_TYPES, type ContentType } from "@/lib/db/enums";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import {
  allTags,
  baseCandidates,
  companyChoices,
  librarySummary,
  listAssets,
  type AssetFilters,
  type AssetView,
} from "@/server/content/assets";
import { countNewDemoLeads } from "@/server/content/leads";
import { assetListStats, libraryActivity } from "@/server/content/insights";
import { openRequestCounts } from "@/server/content/requests";
import { listYoutube, sourceAssetChoices } from "@/server/content/youtube";
import { YoutubeTab } from "@/components/content/YoutubeTab";
import { YT_VIDEO_STATUSES, type YtVideoStatus } from "@/lib/db/enums";

export const metadata: Metadata = { title: "Content Library" };

export default function LibraryPage({ searchParams }: PageProps<"/library">) {
  return (
    <>
      <PageHeader
        title="Content Library"
        description="Every tutorial, demo, deck and YouTube video made for sales, with their permanent IDs."
      />
      <Suspense fallback={<StatusMessage title="Loading…" />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/** The activity row's ranges (D-075): 7, 30 or 90 days; 30 by default. */
const RANGES = [7, 30, 90] as const;

const SORTS = [
  { value: "code", label: "ID" },
  { value: "title", label: "Title" },
  { value: "updated", label: "Recently updated" },
];

const VIDEO_SORTS = [
  { value: "code", label: "ID" },
  { value: "title", label: "Title" },
  { value: "published", label: "Newest published" },
];

async function Library({ searchParams }: Pick<PageProps<"/library">, "searchParams">) {
  const viewer = await requireUser();
  const p = await searchParams;
  const db = getDb();
  const tab: LibraryTab = LIBRARY_TABS.some((t) => t.key === one(p.tab))
    ? (one(p.tab) as LibraryTab)
    : "demos";
  const type = LIBRARY_TABS.find((t) => t.key === tab)!.type;
  const status = one(p.status);
  const filters: AssetFilters = {
    type: type ?? undefined,
    scope:
      one(p.scope) === "client" || one(p.scope) === "standard"
        ? (one(p.scope) as "client")
        : undefined,
    companyId: one(p.company),
    status:
      status && ([...CONTENT_STATUSES, "all"] as string[]).includes(status)
        ? (status as AssetFilters["status"])
        : "active",
    tag: one(p.tag),
    q: one(p.q),
  };
  const sort = SORTS.some((s) => s.value === one(p.sort)) ? one(p.sort)! : "code";
  const canManage = can(viewer, "content.manage");
  const days = RANGES.find((r) => String(r) === one(p.range)) ?? 30;
  const since = new Date((await appNow()).getTime() - days * 24 * 60 * 60 * 1000);

  const [summary, newLeads, assets, companies, tags, ...bases] = await Promise.all([
    librarySummary(db, viewer),
    countNewDemoLeads(db),
    type ? listAssets(db, viewer, filters) : Promise.resolve([] as AssetView[]),
    companyChoices(db),
    allTags(db),
    ...CONTENT_TYPES.map((t) => baseCandidates(db, t)),
  ]);
  const videoSort = VIDEO_SORTS.some((s) => s.value === one(p.sort)) ? one(p.sort)! : "code";
  const videoStatus = YT_VIDEO_STATUSES.find((s) => s === one(p.vstatus)) as
    YtVideoStatus | undefined;
  const [numbers, activity, requested, youtube, sourceAssets] = await Promise.all([
    assetListStats(
      db,
      assets.map((a) => a.id),
    ),
    libraryActivity(db, since),
    openRequestCounts(
      db,
      assets.map((a) => a.id),
    ),
    type ? null : listYoutube(db, viewer, { q: one(p.q), status: videoStatus }),
    type || !canManage ? Promise.resolve([]) : sourceAssetChoices(db),
  ]);
  const basesByType = Object.fromEntries(CONTENT_TYPES.map((t, i) => [t, bases[i]])) as Record<
    ContentType,
    { code: string; title: string }[]
  >;
  const sorted = [...assets].sort((a, b) =>
    sort === "title"
      ? a.title.localeCompare(b.title)
      : sort === "updated"
        ? b.updatedAt.getTime() - a.updatedAt.getTime()
        : a.code.localeCompare(b.code),
  );

  const stats = [
    { label: "Tutorials", value: summary.tutorials.total },
    {
      label: `Demos (${summary.demos.standard} standard · ${summary.demos.client} client)`,
      value: summary.demos.total,
    },
    {
      label: `Decks (${summary.decks.standard} standard · ${summary.decks.client} client)`,
      value: summary.decks.total,
    },
    {
      label: `YouTube videos (${summary.youtubePublished} published)`,
      value: summary.youtubeVideos,
    },
    { label: `Playlists (${summary.playlistsLive} live)`, value: summary.playlists },
  ];

  return (
    <>
      <section className={styles.summary} aria-label="Library counts">
        {stats.map((s) => (
          <div key={s.label} className={styles.stat}>
            <span className={styles.statValue}>{s.value}</span>
            <span className={styles.statLabel}>{s.label}</span>
          </div>
        ))}
      </section>

      <section className={styles.card} aria-label="Library activity">
        <div className={styles.rangeRow}>
          <h2 className={styles.sectionTitle}>Activity in the last {days} days</h2>
          <nav className={styles.tabs} aria-label="Activity range">
            {RANGES.map((r) => (
              <Link
                key={r}
                href={`/library?tab=${tab}&range=${r}`}
                className={r === days ? styles.tabActive : styles.tab}
                aria-current={r === days ? "page" : undefined}
              >
                {r} days
              </Link>
            ))}
          </nav>
        </div>
        <div className={styles.summary}>
          {[
            ["Links created", activity.linksCreated],
            ["Opens", activity.opens],
            ["Unique viewers", activity.viewers],
            ["Completions", activity.completions],
            [
              "Average rating",
              activity.averageRating === null ? "–" : `${activity.averageRating}★`,
            ],
          ].map(([label, value]) => (
            <div key={label} className={styles.stat}>
              <span className={styles.statValue}>{value}</span>
              <span className={styles.statLabel}>{label}</span>
            </div>
          ))}
        </div>
        <p className={styles.muted}>Visits by signed-in reps and previews never count.</p>
      </section>

      <div className={styles.topRow}>
        <nav className={styles.tabs} aria-label="Content types">
          {LIBRARY_TABS.map((t) => (
            <Link
              key={t.key}
              href={`/library?tab=${t.key}`}
              className={t.key === tab ? styles.tabActive : styles.tab}
              aria-current={t.key === tab ? "page" : undefined}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <Link href="/library/leads" className={styles.textLink}>
          <UserPlus size={16} aria-hidden /> Demo leads{newLeads ? ` (${newLeads} new)` : ""}
        </Link>
        {canManage && type && (
          <AssetDialogButton
            mode="create"
            defaultType={type}
            companies={companies}
            bases={basesByType}
          />
        )}
      </div>

      {!type ? (
        <>
          <FilterBar
            action="/library"
            hidden={{ tab }}
            search={{ value: one(p.q), placeholder: "Search videos: ID, title, YouTube ID…" }}
            sort={{ value: videoSort, options: VIDEO_SORTS, defaultValue: "code" }}
            filters={[
              {
                name: "vstatus",
                label: "Video status",
                value: videoStatus,
                all: "Any status",
                options: YT_VIDEO_STATUSES.map((s) => ({ value: s, label: VIDEO_STATUS_LABEL[s] })),
              },
            ]}
          />
          <YoutubeTab
            playlists={youtube!.playlists}
            videos={[...youtube!.videos].sort((a, b) =>
              videoSort === "title"
                ? a.title.localeCompare(b.title)
                : videoSort === "published"
                  ? (b.publishDate ?? "").localeCompare(a.publishDate ?? "")
                  : a.code.localeCompare(b.code),
            )}
            totalVideos={youtube!.totalVideos}
            canManage={canManage}
            assets={sourceAssets}
            filtered={Boolean(one(p.q) || videoStatus)}
          />
        </>
      ) : (
        <>
          <FilterBar
            action="/library"
            hidden={{ tab }}
            search={{ value: filters.q, placeholder: "Search ID, title, tags…" }}
            sort={{ value: sort, options: SORTS, defaultValue: "code" }}
            filters={[
              {
                name: "scope",
                label: "Scope",
                value: filters.scope,
                all: "Any scope",
                options: [
                  { value: "standard", label: "Standard" },
                  { value: "client", label: "Made for a company" },
                ],
              },
              {
                name: "company",
                label: "Company",
                value: filters.companyId,
                all: "Any company",
                options: companies.map((c) => ({ value: c.id, label: c.name })),
              },
              {
                name: "status",
                label: "Status",
                value: status,
                all: "Draft and Ready",
                options: [
                  { value: "draft", label: "Draft" },
                  { value: "ready", label: "Ready" },
                  { value: "retired", label: "Retired" },
                  { value: "all", label: "All, with retired" },
                ],
              },
              {
                name: "tag",
                label: "Tag",
                value: filters.tag,
                all: "Any tag",
                options: tags.map((t) => ({ value: t, label: t })),
              },
            ]}
          />
          {sorted.length === 0 ? (
            <div className={styles.empty}>
              <StatusMessage title="Nothing here yet">
                <p>
                  {canManage
                    ? "Create one with New asset, or ask Claude to add it through the Sales Hub connector."
                    : "An Admin (or Claude) adds tutorials, demos and decks here."}
                </p>
              </StatusMessage>
            </div>
          ) : (
            <ul className={styles.list} aria-label="Assets">
              {sorted.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/library/${a.code}`}
                    className={styles.item}
                    aria-label={`${a.code} ${a.title}`}
                  >
                    {a.thumbnailPath ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a signed-in file, not a static image
                      <img src={fileUrl(a.thumbnailPath)} alt="" className={styles.thumb} />
                    ) : (
                      <span className={styles.thumbEmpty}>
                        <PlayCircle size={24} aria-hidden />
                      </span>
                    )}
                    <span className={styles.itemMain}>
                      <span className={styles.code}>{a.code}</span>
                      <span className={styles.itemTitle}>{a.title}</span>
                      <span className={styles.badges}>
                        <Badge tone={a.scope === "client" ? "primary" : "neutral"}>
                          {scopeLabel(a.scope, a.companyName)}
                        </Badge>
                        <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
                        {requested.get(a.id) ? (
                          <Badge tone="warning">Update requested</Badge>
                        ) : null}
                        {a.tags.map((t) => (
                          <span key={t} className={styles.tag}>
                            {t}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className={styles.itemMeta}>
                      {a.currentVersion ? `v${a.currentVersion}` : "No upload yet"}
                      {a.stepCount ? ` · ${a.stepCount} steps` : ""}
                      {a.pageCount ? ` · ${a.pageCount} pages` : ""}
                      <br />
                      Updated {formatIst(a.updatedAt, "d MMM yyyy")}
                      <br />
                      {(() => {
                        const n = numbers.get(a.id);
                        if (!n || !n.links) return "No links yet";
                        return [
                          `${n.links} ${n.links === 1 ? "link" : "links"}`,
                          `${n.opens} ${n.opens === 1 ? "open" : "opens"}`,
                          n.completion === null
                            ? null
                            : `${Math.round(n.completion * 100)}% completed`,
                          n.averageRating === null ? null : `${n.averageRating}★`,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                      })()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
