"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TagInput } from "@/components/ui/TagInput";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import {
  CONTENT_TYPES,
  FORM_FIELD_STATES,
  type ContentMode,
  type ContentScope,
  type ContentStatus,
  type ContentType,
  type DeckDownload,
  type FormFieldState,
} from "@/lib/db/enums";
import { CODE_PREFIX } from "@/lib/validation/content";
import { createContentAsset, updateContentAsset } from "@/server/actions/content";
import { FORM_STATE_LABEL, TYPE_LABEL } from "./labels";
import styles from "./content.module.scss";

type FormConfig = { name: FormFieldState; email: FormFieldState; company: FormFieldState };

export type AssetFormValues = {
  code: string;
  type: ContentType;
  title: string;
  description: string | null;
  scope: ContentScope;
  companyId: string | null;
  baseAssetCode: string | null;
  status: ContentStatus;
  tags: string[];
  defaultMode: ContentMode | null;
  defaultFormConfig: FormConfig | null;
  estimatedMinutes: number | null;
  notes: string | null;
  deckDownload: DeckDownload;
  hasPptx: boolean;
  updatedAt: string;
};

type Props = {
  companies: { id: string; name: string }[];
  /** Standard assets per type, for "Based on". */
  bases: Record<ContentType, { code: string; title: string }[]>;
} & ({ mode: "create"; defaultType: ContentType } | { mode: "edit"; asset: AssetFormValues });

const FORM_DEFAULT: FormConfig = { name: "required", email: "required", company: "optional" };

/** Admin only: New asset, or Edit details of one (F32). */
export function AssetDialogButton(props: Props) {
  const router = useRouter();
  const notify = useToast();
  const editing = props.mode === "edit" ? props.asset : null;
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ContentType>(
    editing?.type ?? (props.mode === "create" ? props.defaultType : "demo"),
  );
  const [code, setCode] = useState("");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [scope, setScope] = useState<ContentScope>(editing?.scope ?? "standard");
  const [companyId, setCompanyId] = useState(editing?.companyId ?? "");
  const [baseCode, setBaseCode] = useState(editing?.baseAssetCode ?? "");
  const [status, setStatus] = useState<ContentStatus>(editing?.status ?? "draft");
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [minutes, setMinutes] = useState(editing?.estimatedMinutes?.toString() ?? "");
  const [mode, setMode] = useState<string>(editing?.defaultMode ?? "");
  const [ownForm, setOwnForm] = useState(Boolean(editing?.defaultFormConfig));
  const [form, setForm] = useState<FormConfig>(editing?.defaultFormConfig ?? FORM_DEFAULT);
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [download, setDownload] = useState<DeckDownload>(editing?.deckDownload ?? "pdf");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const isDeck = type === "deck";

  const save = () =>
    start(async () => {
      setError(null);
      setFieldErrors({});
      const details = {
        title,
        description,
        scope,
        companyId: scope === "client" ? companyId : null,
        baseAssetCode: scope === "client" ? baseCode : null,
        tags,
        defaultMode: isDeck || !mode ? null : mode,
        defaultFormConfig: ownForm ? form : null,
        estimatedMinutes: minutes.trim() ? Number(minutes) : null,
        notes,
        deckDownload: download,
      };
      const r = editing
        ? await updateContentAsset(editing.code, { ...details, status }, editing.updatedAt)
        : await createContentAsset({ ...details, type, code: code || null, status: "draft" });
      if (!r.ok) {
        setFieldErrors(r.fieldErrors ?? {});
        return setError(r.error);
      }
      notify("success", r.message ?? "Saved.");
      setOpen(false);
      if (!editing && r.link) router.push(r.link);
    });

  return (
    <>
      {editing ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          <Pencil size={16} aria-hidden /> Edit details
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus size={16} aria-hidden /> New asset
        </Button>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? `Edit ${editing.code}` : "New asset"}
        size="lg"
      >
        <div className={styles.form}>
          {error && <Alert tone="error">{error}</Alert>}
          {!editing && (
            <div className={styles.grid2}>
              <SelectField
                label="Type"
                value={type}
                onChange={(e) => setType(e.target.value as ContentType)}
                options={CONTENT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
              />
              <TextField
                label="ID (optional)"
                value={code}
                maxLength={20}
                placeholder={`${CODE_PREFIX[type]}-007`}
                hint="Leave empty for the next free ID, or use the one in Claude's registry."
                error={fieldErrors.code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </div>
          )}
          <TextField
            label="Title"
            value={title}
            maxLength={120}
            required
            error={fieldErrors.title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <TextArea
            label="Description (optional)"
            rows={2}
            value={description}
            maxLength={2000}
            onChange={(e) => setDescription(e.target.value)}
          />
          <fieldset className={styles.fieldset}>
            <legend>Who it&rsquo;s for</legend>
            <div className={styles.toggle} role="radiogroup" aria-label="Scope">
              <label className={styles.check}>
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "standard"}
                  onChange={() => setScope("standard")}
                />
                Standard (anyone)
              </label>
              <label className={styles.check}>
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "client"}
                  onChange={() => setScope("client")}
                />
                Made for a company
              </label>
            </div>
            {scope === "client" && (
              <div className={styles.grid2}>
                <SelectField
                  label="Company"
                  value={companyId}
                  error={fieldErrors.companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  options={[
                    { value: "", label: "Choose…" },
                    ...props.companies.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
                <SelectField
                  label="Based on (optional)"
                  value={baseCode}
                  onChange={(e) => setBaseCode(e.target.value)}
                  options={[
                    { value: "", label: "None" },
                    ...props.bases[type]
                      .filter((b) => b.code !== editing?.code)
                      .map((b) => ({ value: b.code, label: `${b.code} ${b.title}` })),
                  ]}
                />
              </div>
            )}
          </fieldset>
          <div className={styles.grid2}>
            {editing && (
              <SelectField
                label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ContentStatus)}
                options={[
                  { value: "draft", label: "Draft" },
                  { value: "ready", label: "Ready" },
                  ...(editing.status === "retired" ? [{ value: "retired", label: "Retired" }] : []),
                ]}
                hint={
                  editing.status === "retired" ? "Choose Draft or Ready to restore it." : undefined
                }
              />
            )}
            <TextField
              label="Estimated minutes (optional)"
              type="number"
              min={1}
              max={120}
              value={minutes}
              error={fieldErrors.estimatedMinutes}
              onChange={(e) => setMinutes(e.target.value)}
              hint={isDeck ? undefined : "Empty: taken from the package's manifest."}
            />
            {isDeck ? (
              editing && (
                <SelectField
                  label="Viewers download"
                  value={download}
                  onChange={(e) => setDownload(e.target.value as DeckDownload)}
                  options={[
                    { value: "pdf", label: "The PDF" },
                    ...(editing.hasPptx ? [{ value: "pptx", label: "The PPTX" }] : []),
                  ]}
                  hint={editing.hasPptx ? undefined : "Upload a PPTX to offer it instead."}
                />
              )
            ) : (
              <SelectField
                label="Default mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                options={[
                  { value: "", label: "The Settings default" },
                  { value: "guided", label: "Guided (click through)" },
                  { value: "autoplay", label: "Autoplay (plays itself)" },
                ]}
              />
            )}
          </div>
          <TagInput
            label="Tags (optional)"
            value={tags}
            onChange={setTags}
            placeholder="Type a tag and press Enter"
            error={fieldErrors.tags}
          />
          <fieldset className={styles.fieldset}>
            <legend>Viewer form</legend>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={ownForm}
                onChange={(e) => setOwnForm(e.target.checked)}
              />
              Use its own form instead of the Settings default
            </label>
            {ownForm && (
              <div className={styles.grid3}>
                {(["name", "email", "company"] as const).map((f) => (
                  <SelectField
                    key={f}
                    label={f === "name" ? "Name" : f === "email" ? "Email" : "Company"}
                    value={form[f]}
                    onChange={(e) => setForm({ ...form, [f]: e.target.value as FormFieldState })}
                    options={FORM_FIELD_STATES.map((s) => ({
                      value: s,
                      label: FORM_STATE_LABEL[s],
                    }))}
                  />
                ))}
              </div>
            )}
          </fieldset>
          <TextArea
            label="Notes (optional, internal)"
            rows={2}
            value={notes}
            maxLength={2000}
            onChange={(e) => setNotes(e.target.value)}
          />
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={save} loading={busy}>
              {editing ? "Save" : "Create"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
