"use client";

// A Demo lead's buttons (F32 phase 3, PRD §7.4): Promote to person (the company is asked for:
// the suggested match is only filled in, never applied by itself), Link to a person, Dismiss.
import { Link2, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { dismissLead, linkLead, promoteLead } from "@/server/actions/share";
import styles from "./content.module.scss";

type Lead = {
  id: string;
  name: string | null;
  email: string;
  company: string | null;
  suggestedCompany: string | null;
  possibleDuplicateId: string | null;
};

export function LeadActions({
  lead,
  people,
}: {
  lead: Lead;
  people: { id: string; label: string }[];
}) {
  const notify = useToast();
  const router = useRouter();
  const [dialog, setDialog] = useState<"promote" | "link" | null>(null);
  const [fullName, setFullName] = useState(lead.name ?? "");
  const [company, setCompany] = useState(lead.suggestedCompany ?? lead.company ?? "");
  const [personId, setPersonId] = useState(lead.possibleDuplicateId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const who = lead.name ?? lead.email;

  const done = (r: { ok: true; message?: string } | { ok: false; error: string }) => {
    if (!r.ok) return setError(r.error);
    notify("success", r.message ?? "Done.");
    setDialog(null);
  };

  return (
    <span className={styles.linkActions}>
      <Button variant="secondary" onClick={() => (setError(null), setDialog("promote"))}>
        <UserPlus size={16} aria-hidden /> Promote
      </Button>
      <Button variant="ghost" onClick={() => (setError(null), setDialog("link"))}>
        <Link2 size={16} aria-hidden /> Link
      </Button>
      <Button
        variant="ghost"
        disabled={busy}
        aria-label={`Dismiss ${who}`}
        onClick={() => start(async () => done(await dismissLead(lead.id)))}
      >
        <X size={16} aria-hidden /> Dismiss
      </Button>

      <Dialog
        open={dialog === "promote"}
        onOpenChange={(o) => setDialog(o ? "promote" : null)}
        title={`Add ${who} to People`}
        description={`A new person with the email ${lead.email}, owned by you, from the Demo form.`}
      >
        <div className={styles.form}>
          <TextField
            label="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <TextField
            label="Company"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            required
            hint={
              lead.suggestedCompany
                ? `${lead.suggestedCompany} is already in Sales Hub; keep it to add them there, or type another name.`
                : "An existing company with this name is used; otherwise it's added."
            }
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !company.trim()}
              onClick={() =>
                start(async () => {
                  const r = await promoteLead(lead.id, { companyName: company, fullName });
                  done(r);
                  if (r.ok) router.push(`/people/${r.personId}`);
                })
              }
            >
              {busy ? "Adding…" : "Add to People"}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={dialog === "link"}
        onOpenChange={(o) => setDialog(o ? "link" : null)}
        title={`Link ${who} to a person`}
        description="Their visits then count for that person. Nothing about the person changes."
      >
        <div className={styles.form}>
          <SelectField
            label="Person"
            value={personId}
            onChange={(e) => setPersonId(e.target.value)}
            options={[
              { value: "", label: "Choose a person" },
              ...people.map((p) => ({ value: p.id, label: p.label })),
            ]}
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || !personId}
              onClick={() => start(async () => done(await linkLead(lead.id, personId)))}
            >
              {busy ? "Linking…" : "Link"}
            </Button>
          </div>
        </div>
      </Dialog>
    </span>
  );
}
