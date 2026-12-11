"use client";

import { Check, PlayCircle } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { doneContentFollowUp } from "@/server/actions/share";
import type { ContentFollowUp } from "@/server/content/suggestions";
import styles from "./today.module.scss";

/**
 * Content follow-ups (F32 phase 4, D-075): suggestions from what viewers did with your links.
 * Done hides one for you; nothing here changes a plan or a follow-up date.
 */
export function ContentFollowUps({ items }: { items: ContentFollowUp[] }) {
  if (!items.length) return null;
  return (
    <section className={styles.section} aria-label="Content follow-ups">
      <h2 className={styles.sectionTitle}>
        Content follow-ups <span className={styles.badge}>{items.length}</span>
      </h2>
      <p className={styles.muted}>
        From what people did with the links you shared. Suggestions only: your plans stay as they
        are.
      </p>
      <ul className={styles.list}>
        {items.map((f) => (
          <Row key={f.key} item={f} />
        ))}
      </ul>
    </section>
  );
}

function Row({ item }: { item: ContentFollowUp }) {
  const notify = useToast();
  const [busy, start] = useTransition();
  return (
    <li className={styles.task} aria-label={item.text}>
      <div className={styles.taskMain}>
        <Link href={item.href} className={styles.taskName}>
          {item.name}
        </Link>
        <span className={item.priority === "high" ? styles.reason : styles.detail}>
          <PlayCircle size={14} aria-hidden /> {item.text}
        </span>
        <span className={styles.muted}>
          {item.assetCode} ·{" "}
          <Link href={`/library/${item.assetCode}?tab=links`}>See the link&rsquo;s visits</Link>
        </span>
      </div>
      <div className={styles.taskActions}>
        <Button
          variant="secondary"
          disabled={busy}
          aria-label={`Done: ${item.text}`}
          onClick={() =>
            start(async () => {
              const r = await doneContentFollowUp(item.key);
              notify(r.ok ? "success" : "error", r.ok ? "Done." : r.error);
            })
          }
        >
          <Check size={16} aria-hidden /> Done
        </Button>
      </div>
    </li>
  );
}
