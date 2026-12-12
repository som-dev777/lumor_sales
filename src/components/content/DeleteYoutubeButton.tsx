"use client";

// Admin: delete a playlist (its videos stay) or a video (it leaves every playlist). D-076.
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { deleteYoutube } from "@/server/actions/youtube";

export function DeleteYoutubeButton({ code, title }: { code: string; title: string }) {
  const notify = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const isVideo = code.startsWith("VID-");
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <Trash2 size={16} aria-hidden /> Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${code}?`}
        description={`"${title}" is removed from the Content Library${isVideo ? " and from every playlist" : "; its videos stay"}. The ID ${code} is never used again.`}
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        onConfirm={() =>
          start(async () => {
            const r = await deleteYoutube(code);
            notify(r.ok ? "success" : "error", r.ok ? (r.message ?? "Deleted.") : r.error);
            if (r.ok) {
              setOpen(false);
              router.push("/library?tab=youtube");
            }
          })
        }
      />
    </>
  );
}
