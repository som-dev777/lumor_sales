"use client";

import { Archive } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { retireContentAsset } from "@/server/actions/content";

/** Admin only: retire an asset (F32). Links already sent keep working (D-069). */
export function RetireButton({ code, title }: { code: string; title: string }) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const retire = () =>
    start(async () => {
      const r = await retireContentAsset(code);
      notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Retired.") : r.error);
      if (r.ok) setOpen(false);
    });
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <Archive size={16} aria-hidden /> Retire
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Retire ${code}?`}
        description={`"${title}" leaves sharing and the Library counts. Links already sent keep working on its last version. You can restore it with Edit details.`}
        confirmLabel="Retire"
        tone="danger"
        busy={busy}
        onConfirm={retire}
      />
    </>
  );
}
