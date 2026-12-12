"use client";

// Update demo (F32 phase 5, PRD §8.8): anyone signed in says what changed, with up to 3
// screenshots → UR-001. The Admins get a bell alert; the server checks the files again.
import { RefreshCw } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextArea } from "@/components/ui/TextArea";
import { useToast } from "@/components/ui/Toast";
import {
  MAX_REQUEST_FILE_BYTES,
  MAX_REQUEST_FILES,
  MAX_REQUEST_TOTAL_BYTES,
} from "@/lib/validation/youtube";
import { raiseUpdateRequest } from "@/server/actions/youtube";
import styles from "./content.module.scss";

export function UpdateRequestButton({ code, title }: { code: string; title: string }) {
  const notify = useToast();
  const files = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const send = () => {
    const picked = Array.from(files.current?.files ?? []);
    if (notes.trim().length < 3) return setError("Say what changed.");
    if (picked.length > MAX_REQUEST_FILES) {
      return setError(`Attach at most ${MAX_REQUEST_FILES} screenshots.`);
    }
    if (picked.some((f) => f.size > MAX_REQUEST_FILE_BYTES)) {
      return setError("Each screenshot must be 2 MB or less.");
    }
    if (picked.reduce((n, f) => n + f.size, 0) > MAX_REQUEST_TOTAL_BYTES) {
      return setError("The screenshots are over 4 MB together. Use smaller images.");
    }
    start(async () => {
      setError(null);
      const form = new FormData();
      form.set("notes", notes);
      for (const f of picked) form.append("files", f);
      const r = await raiseUpdateRequest(code, form);
      if (!r.ok) return setError(r.error);
      notify("success", r.message ?? "Sent.");
      setOpen(false);
    });
  };

  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setNotes("");
          setError(null);
          if (files.current) files.current.value = "";
          setOpen(true);
        }}
      >
        <RefreshCw size={16} aria-hidden /> Update demo
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Update ${code}`}
        description={`Tell the team what needs changing in “${title}”. The Admins are told, and Claude can pick it up.`}
      >
        <div className={styles.form}>
          {error && <Alert tone="error">{error}</Alert>}
          <TextArea
            label="What changed?"
            required
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <label className={styles.fileField}>
            <span>Screenshots (optional: up to 3 PNG, JPG or WebP, 2 MB each)</span>
            <input
              ref={files}
              type="file"
              name="files"
              multiple
              accept="image/png,image/jpeg,image/webp"
            />
          </label>
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={send}>
              Send request
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
