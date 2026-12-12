"use client";

// New / Edit a YouTube playlist or video (F32 phase 5, D-076). Admins only; the server checks.
// An edit sends the time the form was opened, so a change made meanwhile isn't overwritten.
import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import {
  YT_PLAYLIST_STATUSES,
  YT_VIDEO_STATUSES,
  type YtPlaylistStatus,
  type YtVideoStatus,
} from "@/lib/db/enums";
import { formatDuration } from "@/lib/validation/youtube";
import { savePlaylist, saveVideo } from "@/server/actions/youtube";
import { PLAYLIST_STATUS_LABEL, VIDEO_STATUS_LABEL } from "./labels";
import styles from "./content.module.scss";

export type PlaylistValues = {
  code: string;
  title: string;
  url: string | null;
  description: string | null;
  status: YtPlaylistStatus;
  updatedAt: string;
};

export type VideoValues = {
  code: string;
  title: string;
  url: string | null;
  status: YtVideoStatus;
  publishDate: string | null;
  durationSeconds: number | null;
  sourceAssetCode: string | null;
  description: string | null;
  notes: string | null;
  updatedAt: string;
};

type Props =
  | { kind: "playlist"; current?: PlaylistValues }
  | {
      kind: "video";
      current?: VideoValues;
      /** Assets for "Source asset". */
      assets: { code: string; title: string }[];
    };

export function YoutubeDialogButton(props: Props) {
  const notify = useToast();
  const router = useRouter();
  const editing = Boolean(props.current);
  const what = props.kind === "playlist" ? "playlist" : "video";
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();

  const p = props.kind === "playlist" ? props.current : undefined;
  const v = props.kind === "video" ? props.current : undefined;
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("planned");
  const [publishDate, setPublishDate] = useState("");
  const [duration, setDuration] = useState("");
  const [source, setSource] = useState("");
  const [notes, setNotes] = useState("");

  const reset = () => {
    const c = props.current;
    setTitle(c?.title ?? "");
    setUrl(c?.url ?? "");
    setDescription(c?.description ?? "");
    setStatus(c?.status ?? "planned");
    setPublishDate(v?.publishDate ?? "");
    setDuration(formatDuration(v?.durationSeconds));
    setSource(v?.sourceAssetCode ?? "");
    setNotes(v?.notes ?? "");
    setError(null);
    setFieldErrors({});
  };

  const save = () =>
    start(async () => {
      setError(null);
      setFieldErrors({});
      const r =
        props.kind === "playlist"
          ? await savePlaylist(
              p?.code ?? null,
              { title, url, description, status },
              p?.updatedAt ?? null,
            )
          : await saveVideo(
              v?.code ?? null,
              {
                title,
                url,
                description,
                status,
                publishDate,
                duration,
                sourceAssetCode: source,
                notes,
              },
              v?.updatedAt ?? null,
            );
      if (!r.ok) {
        setFieldErrors(r.fieldErrors ?? {});
        return setError(r.error);
      }
      notify("success", r.message ?? "Saved.");
      setOpen(false);
      if (!editing && r.link) router.push(r.link);
    });

  const statuses =
    props.kind === "playlist"
      ? YT_PLAYLIST_STATUSES.map((s) => ({ value: s, label: PLAYLIST_STATUS_LABEL[s] }))
      : YT_VIDEO_STATUSES.map((s) => ({ value: s, label: VIDEO_STATUS_LABEL[s] }));

  return (
    <>
      <Button
        variant={editing ? "ghost" : "secondary"}
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        {editing ? <Pencil size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
        {editing ? "Edit" : `New ${what}`}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? `Edit ${props.current!.code}` : `New ${what}`}
        description={
          editing
            ? undefined
            : `It gets the next free ID (${props.kind === "playlist" ? "PL-001" : "VID-001"}…), which is never reused.`
        }
      >
        <div className={styles.form}>
          {error && <Alert tone="error">{error}</Alert>}
          <TextField
            label="Title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={fieldErrors.title}
          />
          <TextField
            label="YouTube link"
            type="url"
            placeholder={
              props.kind === "playlist"
                ? "https://www.youtube.com/playlist?list=…"
                : "https://www.youtube.com/watch?v=…"
            }
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            error={fieldErrors.url}
            hint={props.kind === "video" ? "The YouTube ID is read from it." : undefined}
          />
          <div className={styles.grid2}>
            <SelectField
              label="Status"
              options={statuses}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              error={fieldErrors.status}
            />
            {props.kind === "video" && (
              <TextField
                label="Publish date"
                type="date"
                value={publishDate}
                onChange={(e) => setPublishDate(e.target.value)}
                error={fieldErrors.publishDate}
              />
            )}
          </div>
          {props.kind === "video" && (
            <div className={styles.grid2}>
              <TextField
                label="Length"
                placeholder="12:34"
                inputMode="numeric"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                error={fieldErrors.duration ?? fieldErrors.durationSeconds}
                hint="Minutes:seconds."
              />
              <SelectField
                label="Source asset"
                options={[
                  { value: "", label: "None" },
                  ...props.assets.map((a) => ({ value: a.code, label: `${a.code} ${a.title}` })),
                ]}
                value={source}
                onChange={(e) => setSource(e.target.value)}
                error={fieldErrors.sourceAssetCode}
                hint="The tutorial (or demo) it was made from."
              />
            </div>
          )}
          <TextArea
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={fieldErrors.description}
          />
          {props.kind === "video" && (
            <TextArea
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              error={fieldErrors.notes}
            />
          )}
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={save}>
              {editing ? "Save" : `Create ${what}`}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
