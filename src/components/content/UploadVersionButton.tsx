"use client";

import { Upload } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextArea } from "@/components/ui/TextArea";
import { useToast } from "@/components/ui/Toast";
import type { ContentType } from "@/lib/db/enums";
import { MAX_UPLOAD_BYTES } from "@/lib/validation/content";
import {
  finishContentUpload,
  startContentUpload,
  uploadContentChunk,
} from "@/server/actions/content";
import styles from "./content.module.scss";

type Props = {
  code: string;
  type: ContentType;
  /** Decks: a PPTX can be added once a PDF version exists. */
  hasVersion: boolean;
};

type Kind = "package" | "pdf" | "pptx";

/**
 * Admin only: upload a new version (F32). The file goes up in 2 MB pieces (Netlify takes about
 * 6 MB a request), then the server checks it and lists every problem if it's refused.
 */
export function UploadVersionButton({ code, type, hasVersion }: Props) {
  const notify = useToast();
  const isDeck = type === "deck";
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>(isDeck ? "pdf" : "package");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const busy = progress !== null;

  const reset = () => {
    setFile(null);
    setNote("");
    setError(null);
    setProblems([]);
    setProgress(null);
  };

  const ext = kind === "package" ? ".zip" : kind === "pdf" ? ".pdf" : ".pptx";

  async function upload() {
    setError(null);
    setProblems([]);
    setWarnings([]);
    if (!file) return setError(`Choose a ${ext} file.`);
    if (!file.name.toLowerCase().endsWith(ext)) return setError(`Choose a ${ext} file.`);
    if (file.size > MAX_UPLOAD_BYTES) return setError("The file is too big: 30 MB at most.");
    setProgress(0);
    try {
      const s = await startContentUpload({
        asset: code,
        kind,
        fileName: file.name,
        totalBytes: file.size,
        changeNote: note,
      });
      if (!s.ok) return setError(s.error);
      for (let i = 0; i < s.chunkCount; i++) {
        const form = new FormData();
        form.set("uploadId", s.uploadId);
        form.set("index", String(i));
        form.set("chunk", file.slice(i * s.chunkBytes, (i + 1) * s.chunkBytes));
        const r = await uploadContentChunk(form);
        if (!r.ok) return setError(r.error);
        setProgress(Math.round(((i + 1) / s.chunkCount) * 90));
      }
      const done = await finishContentUpload(s.uploadId);
      if (!done.ok) {
        setError(done.error);
        setProblems(done.errors ?? []);
        return;
      }
      setProgress(100);
      notify(
        "success",
        kind === "pptx"
          ? `PPTX added to version ${done.version}.`
          : `Version ${done.version} uploaded${done.madeReady ? " and marked Ready" : ""}.`,
      );
      if (done.warnings.length) {
        setWarnings(done.warnings);
        setFile(null);
        setNote("");
      } else {
        reset();
        setOpen(false);
      }
    } catch {
      setError("The upload stopped (connection lost?). Please try again.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          reset();
          setWarnings([]);
          setOpen(true);
        }}
      >
        <Upload size={16} aria-hidden /> Upload new version
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`Upload to ${code}`}
        description={
          isDeck
            ? "A PDF makes a new version (viewers see it). A PPTX is added to the current version as a download."
            : "A zip package from Claude: manifest.json, screens/ and thumbnail.png. Up to 30 MB."
        }
      >
        <div className={styles.form}>
          {warnings.length > 0 && (
            <Alert tone="warning">
              Uploaded, with {warnings.length === 1 ? "a note" : "notes"}:
              <ul className={styles.problems}>
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Alert>
          )}
          {error && (
            <Alert tone="error">
              {error}
              {problems.length > 0 && (
                <ul className={styles.problems} aria-label="Problems">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </Alert>
          )}
          {isDeck && (
            <div className={styles.toggle} role="radiogroup" aria-label="File type">
              <label className={styles.check}>
                <input
                  type="radio"
                  name="kind"
                  checked={kind === "pdf"}
                  onChange={() => setKind("pdf")}
                />
                PDF (new version)
              </label>
              <label className={styles.check}>
                <input
                  type="radio"
                  name="kind"
                  checked={kind === "pptx"}
                  disabled={!hasVersion}
                  onChange={() => setKind("pptx")}
                />
                PPTX (download for the current version)
              </label>
            </div>
          )}
          <label className={styles.fileField}>
            <span>File ({ext}, up to 30 MB)</span>
            <input
              type="file"
              accept={ext}
              aria-label="File"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {kind !== "pptx" && (
            <TextArea
              label="Change note"
              rows={2}
              value={note}
              maxLength={1000}
              placeholder="What's new in this version, e.g. new pricing screen (UR-003)"
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          {busy && (
            <progress
              className={styles.progress}
              aria-label="Upload progress"
              value={progress}
              max={100}
            />
          )}
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              {warnings.length ? "Close" : "Cancel"}
            </Button>
            <Button onClick={upload} loading={busy}>
              Upload
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
