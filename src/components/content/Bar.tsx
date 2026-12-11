"use client";

// One horizontal bar for the Analytics tab (F32 phase 4). Its width is a CSS variable set from
// script, never an inline style (CLAUDE.md).
import styles from "./content.module.scss";

export function Bar({ share, strong = false }: { share: number; strong?: boolean }) {
  const pct = `${Math.max(0, Math.min(1, share)) * 100}%`;
  return (
    <span className={styles.barTrack} aria-hidden>
      <span
        className={strong ? styles.barFillStrong : styles.barFill}
        ref={(el) => el?.style.setProperty("--bar", pct)}
      />
    </span>
  );
}
