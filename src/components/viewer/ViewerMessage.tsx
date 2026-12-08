// A viewer page's error states (F32 phase 2, PRD §6.7): never a blank page.
import Image from "next/image";
import { COPY, LUMOR_SITE } from "@/lib/content-copy";
import styles from "./viewer.module.scss";

export function ViewerMessage({ kind }: { kind: "inactive" | "not-ready" }) {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="viewer-message">
        <div className={styles.brand}>
          <Image
            src="/lumor-logo.png"
            alt="Lumor"
            width={110}
            height={32}
            className={styles.brandLogo}
            priority
          />
        </div>
        <h1 className={styles.body} id="viewer-message">
          {kind === "inactive" ? COPY.errors.inactive : COPY.errors.notReady}
        </h1>
        <a className={styles.primary} href={LUMOR_SITE} rel="noopener">
          {COPY.errors.visit}
        </a>
      </section>
    </main>
  );
}

export function ViewerLoading() {
  return (
    <main className={styles.page}>
      <p className={styles.muted} role="status">
        Loading…
      </p>
    </main>
  );
}
