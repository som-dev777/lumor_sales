"use client";

// An ordered list Admins rearrange (F32 phase 5, PRD §8.7, D-076): drag a row, or use Move up /
// Move down (keyboards and phones). For a playlist's videos it also adds and removes. Nothing is
// saved until Save; a playlist's save is refused if it changed since the page was loaded.
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { savePlaylistItems, savePlaylistOrder } from "@/server/actions/youtube";
import styles from "./content.module.scss";

export type OrderItem = { code: string; title: string; href: string; meta?: ReactNode };

type Props = {
  label: string;
  items: OrderItem[];
  canEdit: boolean;
  empty: string;
} & (
  | { mode: "playlists" }
  | {
      mode: "items";
      playlistCode: string;
      updatedAt: string;
      /** Videos not in the playlist yet, for "Add video". */
      addable: { code: string; title: string }[];
    }
);

export function OrderEditor(props: Props) {
  const notify = useToast();
  const [order, setOrder] = useState(props.items);
  const [dragging, setDragging] = useState<number | null>(null);
  const [adding, setAdding] = useState("");
  const [busy, start] = useTransition();
  const dirty = order.map((i) => i.code).join() !== props.items.map((i) => i.code).join();
  const known = new Map(
    [
      ...props.items,
      ...(props.mode === "items"
        ? props.addable.map((v) => ({ ...v, href: `/library/youtube/${v.code}` }))
        : []),
    ].map((i) => [i.code, i]),
  );
  const addable =
    props.mode === "items"
      ? props.addable.filter((v) => !order.some((o) => o.code === v.code))
      : [];
  const removed = props.items.filter((i) => !order.some((o) => o.code === i.code));
  const choices = [...addable, ...removed.filter((r) => !addable.some((a) => a.code === r.code))];

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setOrder(next);
  };

  const save = () =>
    start(async () => {
      const codes = order.map((i) => i.code);
      const r =
        props.mode === "playlists"
          ? await savePlaylistOrder(codes)
          : await savePlaylistItems(props.playlistCode, codes, props.updatedAt);
      notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Saved.") : r.error);
    });

  return (
    <div className={styles.orderEditor}>
      {order.length === 0 ? (
        <p className={styles.muted}>{props.empty}</p>
      ) : (
        <ol className={styles.orderList} aria-label={props.label}>
          {order.map((item, i) => (
            <li
              key={item.code}
              className={dragging === i ? styles.orderRowDragging : styles.orderRow}
              draggable={props.canEdit}
              onDragStart={(e) => {
                setDragging(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", item.code);
              }}
              onDragOver={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                if (dragging !== i) {
                  move(dragging, i);
                  setDragging(i);
                }
              }}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => setDragging(null)}
            >
              {props.canEdit && <GripVertical size={16} aria-hidden className={styles.grip} />}
              <span className={styles.orderPos}>{i + 1}</span>
              <span className={styles.orderMain}>
                <Link href={item.href}>
                  <span className={styles.code}>{item.code}</span> {item.title}
                </Link>
                {item.meta && <span className={styles.muted}>{item.meta}</span>}
              </span>
              {props.canEdit && (
                <span className={styles.orderButtons}>
                  <Button
                    variant="ghost"
                    disabled={i === 0 || busy}
                    onClick={() => move(i, i - 1)}
                    aria-label={`Move ${item.code} up`}
                  >
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={i === order.length - 1 || busy}
                    onClick={() => move(i, i + 1)}
                    aria-label={`Move ${item.code} down`}
                  >
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                  {props.mode === "items" && (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setOrder(order.filter((o) => o.code !== item.code))}
                      aria-label={`Remove ${item.code} from the playlist`}
                    >
                      <X size={16} aria-hidden />
                    </Button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {props.canEdit && props.mode === "items" && choices.length > 0 && (
        <div className={styles.orderAdd}>
          <select
            className={styles.inlineSelect}
            aria-label="Video to add"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          >
            <option value="">Choose a video…</option>
            {choices.map((v) => (
              <option key={v.code} value={v.code}>
                {v.code} {v.title}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            disabled={!adding || busy}
            onClick={() => {
              const item = known.get(adding);
              if (item) setOrder([...order, item]);
              setAdding("");
            }}
          >
            <Plus size={16} aria-hidden /> Add video
          </Button>
        </div>
      )}
      {props.canEdit && dirty && (
        <div className={styles.formActions}>
          <Button variant="secondary" disabled={busy} onClick={() => setOrder(props.items)}>
            Undo changes
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {props.mode === "playlists" ? "Save order" : "Save playlist"}
          </Button>
        </div>
      )}
    </div>
  );
}
