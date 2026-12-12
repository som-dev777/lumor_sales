import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { DeleteYoutubeButton } from "@/components/content/DeleteYoutubeButton";
import { OrderEditor } from "@/components/content/OrderEditor";
import styles from "@/components/content/content.module.scss";
import {
  PLAYLIST_STATUS_LABEL,
  VIDEO_STATUS_LABEL,
  VIDEO_STATUS_TONE,
} from "@/components/content/labels";
import { YoutubeDialogButton } from "@/components/content/YoutubeDialogButton";
import { Badge } from "@/components/ui/Badge";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { getDb } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import { formatDuration } from "@/lib/validation/youtube";
import {
  findVideo,
  getPlaylist,
  PLAYLIST_ENTITY,
  sourceAssetChoices,
  VIDEO_ENTITY,
} from "@/server/content/youtube";

export const metadata: Metadata = { title: "YouTube" };

// A playlist (PL-001: its videos in order, drag to reorder) or a video (VID-001: details and
// its playlists). F32 phase 5, PRD §8.7, D-076.
export default function YoutubePage({ params }: PageProps<"/library/youtube/[code]">) {
  return (
    <Suspense fallback={<StatusMessage title="Loading…" />}>
      <YoutubeItem params={params} />
    </Suspense>
  );
}

async function YoutubeItem({ params }: Pick<PageProps<"/library/youtube/[code]">, "params">) {
  const viewer = await requireUser();
  const code = decodeURIComponent((await params).code).toUpperCase();
  if (!/^(PL|VID)-\d{3,6}$/.test(code)) notFound();
  const db = getDb();
  const canManage = can(viewer, "content.manage");
  const back = (
    <p className={styles.muted}>
      <Link href="/library?tab=youtube">← YouTube</Link>
    </p>
  );

  if (code.startsWith("PL-")) {
    const got = await getPlaylist(db, viewer, code);
    if (!got) notFound();
    const { playlist: p, videos, others } = got;
    return (
      <>
        {back}
        <section className={styles.card} aria-label={`${p.code} ${p.title}`}>
          <div className={styles.header}>
            <div>
              <span className={styles.code}>{p.code} · YouTube playlist</span>
              <h1 className={styles.title}>{p.title}</h1>
              <div className={styles.badges}>
                <Badge tone={p.status === "live" ? "success" : "neutral"}>
                  {PLAYLIST_STATUS_LABEL[p.status]}
                </Badge>
                <Badge tone="neutral">
                  {videos.length} {videos.length === 1 ? "video" : "videos"}
                </Badge>
              </div>
              {p.description && <p>{p.description}</p>}
              <p className={styles.muted}>
                Updated {formatIst(p.updatedAt)}
                {p.updatedByLabel ? ` by ${p.updatedByLabel}` : ""}
                {p.url && (
                  <>
                    {" · "}
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      Open on YouTube <ExternalLink size={14} aria-hidden />
                    </a>
                  </>
                )}
              </p>
            </div>
            {canManage && (
              <div className={styles.actions}>
                <YoutubeDialogButton
                  kind="playlist"
                  current={{
                    code: p.code,
                    title: p.title,
                    url: p.url,
                    description: p.description,
                    status: p.status,
                    updatedAt: p.updatedAt.toISOString(),
                  }}
                />
                <DeleteYoutubeButton code={p.code} title={p.title} />
              </div>
            )}
          </div>
        </section>
        <section className={styles.card} aria-label="Videos in this playlist">
          <h2 className={styles.sectionTitle}>Videos, in order</h2>
          <OrderEditor
            key={p.updatedAt.toISOString()}
            mode="items"
            label="Videos in order"
            playlistCode={p.code}
            updatedAt={p.updatedAt.toISOString()}
            canEdit={canManage}
            addable={others.map((v) => ({ code: v.code, title: v.title }))}
            empty={
              canManage
                ? "No videos in this playlist yet: add one below."
                : "No videos in this playlist yet."
            }
            items={videos.map((v) => ({
              code: v.code,
              title: v.title,
              href: `/library/youtube/${v.code}`,
              meta: [
                VIDEO_STATUS_LABEL[v.status],
                v.durationSeconds ? formatDuration(v.durationSeconds) : null,
                v.publishDate,
              ]
                .filter(Boolean)
                .join(" · "),
            }))}
          />
        </section>
        <section className={styles.card} aria-label="Change history">
          <ChangeHistory entityType={PLAYLIST_ENTITY} recordId={p.id} />
        </section>
      </>
    );
  }

  const v = await findVideo(db, code);
  if (!v) notFound();
  const assets = canManage ? await sourceAssetChoices(db) : [];
  return (
    <>
      {back}
      <section className={styles.card} aria-label={`${v.code} ${v.title}`}>
        <div className={styles.header}>
          <div>
            <span className={styles.code}>{v.code} · YouTube video</span>
            <h1 className={styles.title}>{v.title}</h1>
            <div className={styles.badges}>
              <Badge tone={VIDEO_STATUS_TONE[v.status]}>{VIDEO_STATUS_LABEL[v.status]}</Badge>
            </div>
            <p className={styles.muted}>
              Updated {formatIst(v.updatedAt)}
              {v.updatedByLabel ? ` by ${v.updatedByLabel}` : ""}
            </p>
          </div>
          {canManage && (
            <div className={styles.actions}>
              <YoutubeDialogButton
                kind="video"
                assets={assets}
                current={{
                  code: v.code,
                  title: v.title,
                  url: v.url,
                  status: v.status,
                  publishDate: v.publishDate,
                  durationSeconds: v.durationSeconds,
                  sourceAssetCode: v.sourceAssetCode,
                  description: v.description,
                  notes: v.notes,
                  updatedAt: v.updatedAt.toISOString(),
                }}
              />
              <DeleteYoutubeButton code={v.code} title={v.title} />
            </div>
          )}
        </div>
      </section>
      <section className={styles.card} aria-label="Details">
        <dl className={styles.details}>
          <dt>YouTube</dt>
          <dd>
            {v.url ? (
              <a href={v.url} target="_blank" rel="noopener noreferrer">
                {v.youtubeId ?? v.url} <ExternalLink size={14} aria-hidden />
              </a>
            ) : (
              "—"
            )}
          </dd>
          <dt>Published</dt>
          <dd>{v.publishDate ?? "—"}</dd>
          <dt>Length</dt>
          <dd>{v.durationSeconds ? formatDuration(v.durationSeconds) : "—"}</dd>
          <dt>Source asset</dt>
          <dd>
            {v.sourceAssetCode ? (
              <Link href={`/library/${v.sourceAssetCode}`}>
                {v.sourceAssetCode} {v.sourceAssetTitle}
              </Link>
            ) : (
              "—"
            )}
          </dd>
          <dt>Playlists</dt>
          <dd>
            {v.playlists.length
              ? v.playlists.map((p, i) => (
                  <span key={p.code}>
                    {i > 0 && ", "}
                    <Link href={`/library/youtube/${p.code}`}>
                      {p.code} {p.title}
                    </Link>{" "}
                    (#{p.position})
                  </span>
                ))
              : "Not in a playlist"}
          </dd>
          <dt>Description</dt>
          <dd>{v.description ?? "—"}</dd>
          <dt>Notes</dt>
          <dd>{v.notes ?? "—"}</dd>
        </dl>
      </section>
      <section className={styles.card} aria-label="Change history">
        <ChangeHistory entityType={VIDEO_ENTITY} recordId={v.id} />
      </section>
    </>
  );
}
