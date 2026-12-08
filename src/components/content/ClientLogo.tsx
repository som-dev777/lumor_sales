"use client";

// The client logo (F32 phase 2, owner's decision 6): set once on the company, used by all its
// client assets ("Lumor × logo"). Admins upload or remove it here; everyone sees it.
import { ImagePlus, Trash2 } from "lucide-react";
import { useRef, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { removeClientLogo, setClientLogo } from "@/server/actions/content";
import styles from "./content.module.scss";

export function ClientLogo({
  code,
  companyId,
  companyName,
  hasLogo,
  version,
  canManage,
}: {
  code: string;
  companyId: string;
  companyName: string;
  hasLogo: boolean;
  /** Changes when the logo does, so the browser fetches the new one. */
  version: string;
  canManage: boolean;
}) {
  const notify = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();

  const upload = (file: File) =>
    start(async () => {
      const fd = new FormData();
      fd.set("file", file);
      const r = await setClientLogo(code, fd);
      notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Saved.") : r.error);
      if (input.current) input.current.value = "";
    });

  const remove = () =>
    start(async () => {
      const r = await removeClientLogo(code);
      notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Removed.") : r.error);
    });

  return (
    <section aria-label="Client logo">
      <h2 className={styles.sectionTitle}>Client logo</h2>
      <p className={styles.muted}>
        Shown as “Lumor × logo” on the welcome screen of every asset made for {companyName}.
      </p>
      <div className={styles.logoRow}>
        <div className={styles.logoBox}>
          {hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a signed-in file, any size
            <img
              src={`/api/content/files/logo/${companyId}?v=${version}`}
              alt={`${companyName} logo`}
            />
          ) : (
            <span className={styles.muted}>No logo</span>
          )}
        </div>
        {canManage && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg"
              hidden
              aria-label="Client logo file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
              }}
            />
            <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy}>
              <ImagePlus size={16} aria-hidden /> {hasLogo ? "Replace logo" : "Upload logo"}
            </Button>
            {hasLogo && (
              <Button variant="ghost" onClick={remove} disabled={busy}>
                <Trash2 size={16} aria-hidden /> Remove
              </Button>
            )}
          </>
        )}
      </div>
      {canManage && <p className={styles.muted}>PNG, JPG or SVG, at most 1 MB.</p>}
    </section>
  );
}
