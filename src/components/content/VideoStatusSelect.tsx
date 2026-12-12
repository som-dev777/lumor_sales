"use client";

// Inline status on the Videos list (F32 phase 5, PRD §8.7): Admins change it in place.
import { useState, useTransition } from "react";
import { useToast } from "@/components/ui/Toast";
import { YT_VIDEO_STATUSES, type YtVideoStatus } from "@/lib/db/enums";
import { setVideoStatus } from "@/server/actions/youtube";
import { VIDEO_STATUS_LABEL } from "./labels";
import styles from "./content.module.scss";

export function VideoStatusSelect({ code, status }: { code: string; status: YtVideoStatus }) {
  const notify = useToast();
  const [value, setValue] = useState(status);
  const [busy, start] = useTransition();
  return (
    <select
      className={styles.inlineSelect}
      aria-label={`Status of ${code}`}
      value={value}
      disabled={busy}
      onChange={(e) => {
        const next = e.target.value as YtVideoStatus;
        const before = value;
        setValue(next);
        start(async () => {
          const r = await setVideoStatus(code, next);
          if (r.ok) notify("success", r.message ?? "Saved.");
          else {
            setValue(before);
            notify("error", r.error);
          }
        });
      }}
    >
      {YT_VIDEO_STATUSES.map((s) => (
        <option key={s} value={s}>
          {VIDEO_STATUS_LABEL[s]}
        </option>
      ))}
    </select>
  );
}
