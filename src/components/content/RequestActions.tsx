"use client";

// Admin buttons on an update request (F32 phase 5, D-076): In progress, Done (with the version
// that answers it), Dismiss, Reopen. Refused if the request changed since the page was loaded.
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextArea } from "@/components/ui/TextArea";
import { useToast } from "@/components/ui/Toast";
import type { UpdateRequestStatus } from "@/lib/db/enums";
import { moveUpdateRequest } from "@/server/actions/youtube";
import styles from "./content.module.scss";

export function RequestActions({
  code,
  status,
  updatedAt,
  versions,
}: {
  code: string;
  status: UpdateRequestStatus;
  updatedAt: string;
  /** The asset's versions, newest first. */
  versions: number[];
}) {
  const notify = useToast();
  const [closing, setClosing] = useState<"done" | "dismissed" | null>(null);
  const [version, setVersion] = useState(String(versions[0] ?? ""));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const move = (next: UpdateRequestStatus, extra: { version?: number; note?: string } = {}) =>
    start(async () => {
      setError(null);
      const r = await moveUpdateRequest(code, { status: next, ...extra }, updatedAt);
      if (!r.ok) {
        if (closing) setError(r.error);
        else notify("error", r.error);
        return;
      }
      notify("success", r.message ?? "Saved.");
      setClosing(null);
    });

  const open = status === "open" || status === "in_progress";
  return (
    <span className={styles.linkActions}>
      {status === "open" && (
        <Button variant="ghost" disabled={busy} onClick={() => move("in_progress")}>
          In progress
        </Button>
      )}
      {open && (
        <>
          <Button
            variant="secondary"
            disabled={busy || versions.length === 0}
            onClick={() => {
              setVersion(String(versions[0] ?? ""));
              setNote("");
              setError(null);
              setClosing("done");
            }}
          >
            Done
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setNote("");
              setError(null);
              setClosing("dismissed");
            }}
          >
            Dismiss
          </Button>
        </>
      )}
      {!open && (
        <Button variant="ghost" disabled={busy} onClick={() => move("open")}>
          Reopen
        </Button>
      )}
      <Dialog
        open={closing !== null}
        onOpenChange={(o) => !o && setClosing(null)}
        title={closing === "done" ? `${code} is done` : `Dismiss ${code}?`}
        description={
          closing === "done"
            ? "Choose the version that answers it. Whoever asked is told."
            : "Whoever asked is told it was dismissed."
        }
      >
        <div className={styles.form}>
          {error && <Alert tone="error">{error}</Alert>}
          {closing === "done" && (
            <SelectField
              label="Version"
              options={versions.map((v, i) => ({
                value: String(v),
                label: `Version ${v}${i === 0 ? " (current)" : ""}`,
              }))}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          )}
          <TextArea
            label="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className={styles.formActions}>
            <Button variant="secondary" disabled={busy} onClick={() => setClosing(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={() =>
                move(closing!, {
                  ...(closing === "done" && { version: Number(version) }),
                  ...(note.trim() && { note: note.trim() }),
                })
              }
            >
              {closing === "done" ? "Mark done" : "Dismiss"}
            </Button>
          </div>
        </div>
      </Dialog>
    </span>
  );
}
