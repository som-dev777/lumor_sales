// Content Library → YouTube (F32 phase 5, PRD §8.7, D-076): playlists in order (Admins drag to
// reorder) and every video with its status (changed inline by Admins), playlists, publish date,
// length, source asset and YouTube link.
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { formatDuration } from "@/lib/validation/youtube";
import type { PlaylistView, VideoView } from "@/server/content/youtube";
import { DeleteYoutubeButton } from "./DeleteYoutubeButton";
import { OrderEditor } from "./OrderEditor";
import { PLAYLIST_STATUS_LABEL, VIDEO_STATUS_LABEL, VIDEO_STATUS_TONE } from "./labels";
import { VideoStatusSelect } from "./VideoStatusSelect";
import { YoutubeDialogButton } from "./YoutubeDialogButton";
import styles from "./content.module.scss";

export function YoutubeTab({
  playlists,
  videos,
  totalVideos,
  canManage,
  assets,
  filtered,
}: {
  playlists: PlaylistView[];
  videos: VideoView[];
  totalVideos: number;
  canManage: boolean;
  assets: { code: string; title: string }[];
  filtered: boolean;
}) {
  return (
    <div className={styles.youtubeGrid}>
      <section className={styles.card} aria-label="Playlists">
        <div className={styles.rangeRow}>
          <h2 className={styles.sectionTitle}>Playlists ({playlists.length})</h2>
          {canManage && <YoutubeDialogButton kind="playlist" />}
        </div>
        <OrderEditor
          mode="playlists"
          label="Playlists in order"
          canEdit={canManage && playlists.length > 1}
          empty={
            canManage
              ? "No playlists yet. Add one with New playlist, or ask Claude to sync youtube.md."
              : "No playlists yet."
          }
          items={playlists.map((p) => ({
            code: p.code,
            title: p.title,
            href: `/library/youtube/${p.code}`,
            meta: `${PLAYLIST_STATUS_LABEL[p.status]} · ${p.videoCodes.length} ${p.videoCodes.length === 1 ? "video" : "videos"}`,
          }))}
        />
      </section>

      <section className={styles.card} aria-label="Videos">
        <div className={styles.rangeRow}>
          <h2 className={styles.sectionTitle}>
            Videos ({filtered ? `${videos.length} of ${totalVideos}` : totalVideos})
          </h2>
          {canManage && <YoutubeDialogButton kind="video" assets={assets} />}
        </div>
        {videos.length === 0 ? (
          <div className={styles.empty}>
            <StatusMessage title={filtered ? "No videos match" : "No videos yet"}>
              <p>
                {filtered
                  ? "Try other words or another status."
                  : canManage
                    ? "Add one with New video, or ask Claude to sync youtube.md."
                    : "An Admin (or Claude) adds YouTube videos here."}
              </p>
            </StatusMessage>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Videos list">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Playlists</th>
                  <th>Published</th>
                  <th>Length</th>
                  <th>Source asset</th>
                  <th>YouTube</th>
                  {canManage && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {videos.map((v) => (
                  <tr key={v.id}>
                    <td className={styles.nowrap}>
                      <Link href={`/library/youtube/${v.code}`}>{v.code}</Link>
                    </td>
                    <td>{v.title}</td>
                    <td>
                      {canManage ? (
                        <VideoStatusSelect
                          key={v.updatedAt.toISOString()}
                          code={v.code}
                          status={v.status}
                        />
                      ) : (
                        <Badge tone={VIDEO_STATUS_TONE[v.status]}>
                          {VIDEO_STATUS_LABEL[v.status]}
                        </Badge>
                      )}
                    </td>
                    <td>
                      {v.playlists.length
                        ? v.playlists.map((p, i) => (
                            <span key={p.code}>
                              {i > 0 && ", "}
                              <Link href={`/library/youtube/${p.code}`} title={p.title}>
                                {p.code}
                              </Link>
                            </span>
                          ))
                        : "—"}
                    </td>
                    <td className={styles.nowrap}>{v.publishDate ?? "—"}</td>
                    <td>{v.durationSeconds ? formatDuration(v.durationSeconds) : "—"}</td>
                    <td>
                      {v.sourceAssetCode ? (
                        <Link
                          href={`/library/${v.sourceAssetCode}`}
                          title={v.sourceAssetTitle ?? ""}
                        >
                          {v.sourceAssetCode}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {v.url ? (
                        <a
                          href={v.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${v.code} on YouTube`}
                        >
                          <ExternalLink size={16} aria-hidden />
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    {canManage && (
                      <td>
                        <span className={styles.linkActions}>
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
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
