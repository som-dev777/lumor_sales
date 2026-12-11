"use client";

// Edit expiry on a share link (F32 phase 4, D-075): its maker or an Admin; the server checks.
import { CalendarClock } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { changeLinkExpiry } from "@/server/actions/share";
import styles from "./content.module.scss";

export function LinkExpiryButton({
  id,
  label,
  lastDay,
  today,
}: {
  id: string;
  label: string;
  /** The current last day (YYYY-MM-DD), or null for no end. */
  lastDay: string | null;
  today: string;
}) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(lastDay ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (value: string | null) =>
    start(async () => {
      setError(null);
      const r = await changeLinkExpiry(id, value);
      if (r.ok) {
        notify("success", r.message ?? "Saved.");
        setOpen(false);
      } else setError(r.error);
    });
  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setDay(lastDay ?? "");
          setError(null);
          setOpen(true);
        }}
        aria-label={`Edit expiry of the link for ${label}`}
      >
        <CalendarClock size={16} aria-hidden /> Edit expiry
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Edit expiry"
        description={`The link for ${label} works until the end of this day (India time). After it, viewers see “This link is no longer active.”`}
      >
        <div className={styles.form}>
          <TextField
            label="Last day"
            type="date"
            min={today}
            value={day}
            onChange={(e) => setDay(e.target.value)}
            error={error ?? undefined}
          />
          <div className={styles.formActions}>
            <Button variant="secondary" disabled={busy} onClick={() => save(null)}>
              No end date
            </Button>
            <Button variant="primary" loading={busy} disabled={!day} onClick={() => save(day)}>
              Save
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
