"use client";

// A share link's buttons on the asset page (F32 phase 3): Copy, Preview (never counted) and
// Edit expiry and Switch off (its maker or an Admin; the server checks).
import { Check, Copy, ExternalLink, PowerOff } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { deactivateLink } from "@/server/actions/share";
import { LinkExpiryButton } from "./LinkExpiryButton";
import styles from "./content.module.scss";

export function LinkActions({
  id,
  url,
  previewUrl,
  active,
  canSwitchOff,
  label,
  lastDay = null,
  today,
  switchedOff = false,
}: {
  id: string;
  url: string;
  previewUrl: string;
  active: boolean;
  canSwitchOff: boolean;
  label: string;
  /** The link's last day (Edit expiry, phase 4); its maker or an Admin. */
  lastDay?: string | null;
  today?: string;
  /** Switched off for good: no Edit expiry (an expired link can be extended). */
  switchedOff?: boolean;
}) {
  const notify = useToast();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify("error", `Couldn't copy. The link is ${url}`);
    }
  };
  return (
    <span className={styles.linkActions}>
      <Button variant="ghost" onClick={copy} aria-label={`Copy the link for ${label}`}>
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </Button>
      <a
        className={styles.textLink}
        href={previewUrl}
        target="_blank"
        rel="noopener"
        aria-label={`Preview the link for ${label}`}
      >
        <ExternalLink size={16} aria-hidden /> Preview
      </a>
      {canSwitchOff && today && !switchedOff && (
        <LinkExpiryButton id={id} label={label} lastDay={lastDay} today={today} />
      )}
      {active && canSwitchOff && (
        <>
          <Button
            variant="ghost"
            onClick={() => setOpen(true)}
            aria-label={`Switch off the link for ${label}`}
          >
            <PowerOff size={16} aria-hidden /> Switch off
          </Button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Switch this link off?"
            description={`The link for ${label} will show “This link is no longer active.” Its counts stay.`}
            confirmLabel="Switch off"
            tone="danger"
            busy={busy}
            onConfirm={() =>
              start(async () => {
                const r = await deactivateLink(id);
                notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Switched off.") : r.error);
                if (r.ok) setOpen(false);
              })
            }
          />
        </>
      )}
    </span>
  );
}
