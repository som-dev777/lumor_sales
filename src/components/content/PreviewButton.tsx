"use client";

// Preview (F32 phase 2, D-070): a signed link to the public page as a viewer would see it, as
// anyone, a person or a company, in a mode and with a form. Lasts 3 days; never tracked.
import { Eye, ExternalLink, Video } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { CopyField } from "@/components/ui/CopyField";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { useToast } from "@/components/ui/Toast";
import { FORM_FIELD_STATES, type ContentType, type FormFieldState } from "@/lib/db/enums";
import type { FormConfig } from "@/lib/db/schema";
import { loadPreviewTargets, makePreviewLink } from "@/server/actions/content";
import styles from "./content.module.scss";
import { FORM_STATE_LABEL } from "./labels";

type Targets = Awaited<ReturnType<typeof loadPreviewTargets>>;
type As = "anyone" | "person" | "company";

export function PreviewButton({
  code,
  type,
  defaultMode,
  defaultForm,
}: {
  code: string;
  type: ContentType;
  defaultMode: "guided" | "autoplay";
  defaultForm: FormConfig;
}) {
  const notify = useToast();
  const isDeck = type === "deck";
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [as, setAs] = useState<As>("anyone");
  const [personId, setPersonId] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [mode, setMode] = useState(defaultMode);
  const [form, setForm] = useState<FormConfig>(defaultForm);
  const [link, setLink] = useState<{ url: string; recordUrl: string | null } | null>(null);
  const [busy, start] = useTransition();

  const openDialog = () => {
    setOpen(true);
    setLink(null);
    if (!targets) {
      start(async () => {
        try {
          setTargets(await loadPreviewTargets());
        } catch {
          notify("error", "The people and companies didn't load. You can still preview as anyone.");
        }
      });
    }
  };

  const make = () =>
    start(async () => {
      const r = await makePreviewLink(code, {
        as,
        personId: as === "person" ? personId : null,
        companyId: as === "company" ? companyId : null,
        mode: isDeck ? null : mode,
        form,
      });
      if (!r.ok) notify("error", r.error);
      else setLink({ url: r.url, recordUrl: r.recordUrl });
    });

  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setLink(null);
    };

  return (
    <>
      <Button variant="secondary" onClick={openDialog}>
        <Eye size={16} aria-hidden /> Preview
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`Preview ${code}`}
        description="See the page a viewer gets. The link lasts 3 days and is never tracked."
      >
        <div className={styles.form}>
          <SelectField
            label="Preview as"
            value={as}
            onChange={(e) => change(setAs)(e.target.value as As)}
            options={[
              { value: "anyone", label: "Anyone (no name)" },
              { value: "person", label: "A person" },
              { value: "company", label: "A company" },
            ]}
          />
          {as === "person" && (
            <SelectField
              label="Which person"
              value={personId}
              onChange={(e) => change(setPersonId)(e.target.value)}
              options={[
                { value: "", label: targets ? "Choose a person" : "Loading…" },
                ...(targets?.people ?? []).map((p) => ({
                  value: p.id,
                  label: p.company ? `${p.name} · ${p.company}` : p.name,
                })),
              ]}
            />
          )}
          {as === "company" && (
            <SelectField
              label="Which company"
              value={companyId}
              onChange={(e) => change(setCompanyId)(e.target.value)}
              options={[
                { value: "", label: targets ? "Choose a company" : "Loading…" },
                ...(targets?.companies ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}
          {!isDeck && (
            <SelectField
              label="Mode"
              value={mode}
              onChange={(e) => change(setMode)(e.target.value as "guided" | "autoplay")}
              options={[
                { value: "guided", label: "Guided" },
                { value: "autoplay", label: "Autoplay" },
              ]}
            />
          )}
          <fieldset className={styles.fieldset}>
            <legend>Form</legend>
            <div className={styles.grid3}>
              {(["name", "email", "company"] as const).map((f) => (
                <SelectField
                  key={f}
                  label={f === "name" ? "Name" : f === "email" ? "Email" : "Company"}
                  value={form[f]}
                  onChange={(e) =>
                    change(setForm)({ ...form, [f]: e.target.value as FormFieldState })
                  }
                  options={FORM_FIELD_STATES.map((s) => ({ value: s, label: FORM_STATE_LABEL[s] }))}
                />
              ))}
            </div>
          </fieldset>

          {link ? (
            <>
              <CopyField label="Preview link (open it on your phone too)" value={link.url} />
              <div className={styles.formActions}>
                {link.recordUrl && (
                  <a
                    className={styles.textLink}
                    href={link.recordUrl}
                    target="_blank"
                    rel="noopener"
                  >
                    <Video size={16} aria-hidden /> Recording mode
                  </a>
                )}
                <a href={link.url} target="_blank" rel="noopener" className={styles.openLink}>
                  <ExternalLink size={16} aria-hidden /> Open preview
                </a>
              </div>
            </>
          ) : (
            <div className={styles.formActions}>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={make} disabled={busy}>
                {busy ? "Making the link…" : "Make preview link"}
              </Button>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
