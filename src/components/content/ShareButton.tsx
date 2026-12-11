"use client";

// Share content (F32 phase 3, PRD §8.3, D-072): pick tutorials, demos and decks (the company's
// own first), set the link's mode, form, expiry, version pin and note, and make one tracked link
// per item per person (or for a company, or anyone). Each link: Copy, Preview, Add to draft.
// "Mark current plan step as done" is the only thing here that moves a plan.
import { ExternalLink, MessageSquarePlus, Share2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CopyField } from "@/components/ui/CopyField";
import { Dialog } from "@/components/ui/Dialog";
import { SelectField } from "@/components/ui/SelectField";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { FORM_FIELD_STATES, type ContentType, type FormFieldState } from "@/lib/db/enums";
import type { FormConfig } from "@/lib/db/schema";
import type { ShareTarget } from "@/lib/validation/content";
import { loadPreviewTargets } from "@/server/actions/content";
import { addShareToDraft, loadShareables, shareContent } from "@/server/actions/share";
import type { MadeLink, ShareableAsset, ShareResult } from "@/server/content/share";
import styles from "./content.module.scss";
import { FORM_STATE_LABEL } from "./labels";

const TABS: { type: ContentType; label: string }[] = [
  { type: "tutorial", label: "Tutorials" },
  { type: "demo", label: "Demos" },
  { type: "deck", label: "Decks" },
];
type Targets = Awaited<ReturnType<typeof loadPreviewTargets>>;
type PickKind = "person" | "company" | "public";

export type ShareFor =
  /** From a person's page or the People list. */
  | { kind: "people"; people: { id: string; name: string }[]; companyId?: string | null }
  /** From a company's page. */
  | { kind: "company"; companyId: string; companyName: string }
  /** From an asset's page: the target is picked in the panel. */
  | { kind: "asset"; assetId: string; code: string; type: ContentType };

export function ShareButton({
  share,
  label = "Share",
  variant = "secondary",
}: {
  share: ShareFor;
  label?: string;
  variant?: "primary" | "secondary";
}) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<ShareableAsset[] | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [tab, setTab] = useState<ContentType>(share.kind === "asset" ? share.type : "demo");
  const [picked, setPicked] = useState<string[]>(share.kind === "asset" ? [share.assetId] : []);
  const [pick, setPick] = useState<PickKind>("person");
  const [personId, setPersonId] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [mode, setMode] = useState<"" | "guided" | "autoplay">("");
  const [ownForm, setOwnForm] = useState(false);
  const [form, setForm] = useState<FormConfig>({
    name: "required",
    email: "required",
    company: "optional",
  });
  const [expiresOn, setExpiresOn] = useState("");
  const [pinVersion, setPinVersion] = useState(false);
  const [note, setNote] = useState("");
  const [markStepDone, setMarkStepDone] = useState(false);
  const [result, setResult] = useState<ShareResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const forPeople = share.kind === "people" || (share.kind === "asset" && pick === "person");
  const companyFirst =
    share.kind === "people"
      ? (share.companyId ?? null)
      : share.kind === "company"
        ? share.companyId
        : null;

  const openPanel = () => {
    setOpen(true);
    setResult(null);
    setError(null);
    start(async () => {
      if (share.kind !== "asset" && !assets) {
        const r = await loadShareables(companyFirst);
        if (r.ok) setAssets(r.assets);
        else setError(r.error);
      }
      if (share.kind === "asset" && !targets) {
        try {
          setTargets(await loadPreviewTargets());
        } catch {
          setError("The people and companies didn't load. Close and try again.");
        }
      }
    });
  };

  const target = (): ShareTarget | null => {
    if (share.kind === "people")
      return { kind: "people", personIds: share.people.map((p) => p.id) };
    if (share.kind === "company") return { kind: "company", companyId: share.companyId };
    if (pick === "person") return personId ? { kind: "people", personIds: [personId] } : null;
    if (pick === "company") return companyId ? { kind: "company", companyId } : null;
    return { kind: "public" };
  };

  const create = () => {
    const t = target();
    if (!t) return setError(pick === "person" ? "Choose a person." : "Choose a company.");
    if (picked.length === 0) return setError("Tick at least one item to share.");
    setError(null);
    start(async () => {
      const r = await shareContent({
        assetIds: picked,
        target: t,
        mode: mode || null,
        form: ownForm ? form : null,
        expiresOn: expiresOn || null,
        pinVersion,
        note: note.trim() || null,
        markStepDone: forPeople && markStepDone,
      });
      if (!r.ok) return setError(r.error);
      setResult(r);
      notify("success", r.message ?? "Links made.");
    });
  };

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const inTab = (assets ?? []).filter((a) => a.type === tab);
  const hasDemo =
    share.kind === "asset"
      ? share.type !== "deck"
      : (assets ?? []).some((a) => picked.includes(a.id) && a.type !== "deck");

  const title =
    share.kind === "people"
      ? share.people.length === 1
        ? `Share content with ${share.people[0].name}`
        : `Share content with ${share.people.length} people`
      : share.kind === "company"
        ? `Share content with ${share.companyName}`
        : `Share ${share.code}`;

  return (
    <>
      <Button variant={variant} onClick={openPanel}>
        <Share2 size={16} aria-hidden /> {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        size="lg"
        description="Each link is tracked: opens, viewers, how far they got. Visits by your team and previews never count."
      >
        {result ? (
          <Results result={result} onMore={() => setResult(null)} onDone={() => setOpen(false)} />
        ) : (
          <div className={styles.form}>
            {share.kind !== "asset" && (
              <fieldset className={styles.fieldset}>
                <legend>What to share</legend>
                <div className={styles.segmented} role="group" aria-label="Kind">
                  {TABS.map((t) => (
                    <button
                      key={t.type}
                      type="button"
                      aria-pressed={tab === t.type}
                      className={tab === t.type ? styles.segOn : undefined}
                      onClick={() => setTab(t.type)}
                    >
                      {t.label}
                      {(() => {
                        const n = (assets ?? []).filter(
                          (a) => a.type === t.type && picked.includes(a.id),
                        ).length;
                        return n ? ` (${n})` : "";
                      })()}
                    </button>
                  ))}
                </div>
                {assets === null ? (
                  <p className={styles.muted}>Loading…</p>
                ) : inTab.length === 0 ? (
                  <p className={styles.muted}>Nothing Ready to share here yet.</p>
                ) : (
                  <ul className={styles.pickList}>
                    {inTab.map((a) => (
                      <li key={a.id}>
                        <label className={styles.check}>
                          <input
                            type="checkbox"
                            checked={picked.includes(a.id)}
                            onChange={() => toggle(a.id)}
                          />
                          <span className={styles.code}>{a.code}</span> {a.title}
                          {a.scope === "client" && (
                            <span className={styles.tag}>Made for {a.companyName}</span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            )}

            {share.kind === "asset" && (
              <div className={styles.grid2}>
                <SelectField
                  label="Share with"
                  value={pick}
                  onChange={(e) => setPick(e.target.value as PickKind)}
                  options={[
                    { value: "person", label: "A person" },
                    { value: "company", label: "A company" },
                    { value: "public", label: "Anyone (a public link)" },
                  ]}
                />
                {pick === "person" && (
                  <SelectField
                    label="Which person"
                    value={personId}
                    onChange={(e) => setPersonId(e.target.value)}
                    options={[
                      { value: "", label: targets ? "Choose a person" : "Loading…" },
                      ...(targets?.people ?? []).map((p) => ({
                        value: p.id,
                        label: p.company ? `${p.name} · ${p.company}` : p.name,
                      })),
                    ]}
                  />
                )}
                {pick === "company" && (
                  <SelectField
                    label="Which company"
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    options={[
                      { value: "", label: targets ? "Choose a company" : "Loading…" },
                      ...(targets?.companies ?? []).map((c) => ({ value: c.id, label: c.name })),
                    ]}
                  />
                )}
              </div>
            )}

            <fieldset className={styles.fieldset}>
              <legend>Link settings</legend>
              <div className={styles.grid2}>
                {hasDemo && (
                  <SelectField
                    label="Mode"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as typeof mode)}
                    options={[
                      { value: "", label: "Each item's default" },
                      { value: "guided", label: "Guided" },
                      { value: "autoplay", label: "Autoplay" },
                    ]}
                  />
                )}
                <TextField
                  label="Works until (optional)"
                  type="date"
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                  hint="The last day the link opens (India time)."
                />
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={ownForm}
                  onChange={(e) => setOwnForm(e.target.checked)}
                />
                Set the form for these links (otherwise each item&apos;s default)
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
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={pinVersion}
                  onChange={(e) => setPinVersion(e.target.checked)}
                />
                Keep showing today&apos;s version (otherwise the newest)
              </label>
              <TextArea
                label="Internal note (optional, never shown to the viewer)"
                value={note}
                maxLength={500}
                rows={2}
                onChange={(e) => setNote(e.target.value)}
              />
            </fieldset>

            {forPeople && (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={markStepDone}
                  onChange={(e) => setMarkStepDone(e.target.checked)}
                />
                Mark current plan step as done
              </label>
            )}

            {error && <Alert tone="error">{error}</Alert>}
            <div className={styles.formActions}>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={create} disabled={busy}>
                {busy ? "Working…" : "Create links"}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

function Results({
  result,
  onMore,
  onDone,
}: {
  result: ShareResult;
  onMore: () => void;
  onDone: () => void;
}) {
  return (
    <div className={styles.form}>
      {result.stepProblems.length > 0 && (
        <Alert tone="warning">
          Links made, but the plan step wasn&apos;t marked done for{" "}
          {result.stepProblems.map((p) => `${p.name} (${p.message})`).join("; ")}
        </Alert>
      )}
      {result.stepsDone.length > 0 && (
        <p className={styles.muted}>
          Plan step marked done for {result.stepsDone.length}{" "}
          {result.stepsDone.length === 1 ? "person" : "people"}.
        </p>
      )}
      <ul className={styles.linkList} aria-label="Links made">
        {result.links.map((l) => (
          <LinkRow key={l.id} link={l} />
        ))}
      </ul>
      <div className={styles.formActions}>
        <Button variant="secondary" onClick={onMore}>
          Share more
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}

function LinkRow({ link }: { link: MadeLink }) {
  const notify = useToast();
  const [busy, start] = useTransition();
  const [drafted, setDrafted] = useState(false);
  const who = link.personName ?? link.companyName ?? "anyone";
  return (
    <li className={styles.linkRow}>
      <CopyField label={`${link.assetCode} ${link.assetTitle} · for ${who}`} value={link.url} />
      <div className={styles.linkActions}>
        <a className={styles.textLink} href={link.previewUrl} target="_blank" rel="noopener">
          <ExternalLink size={16} aria-hidden /> Preview
        </a>
        {link.personId && (
          <Button
            variant="secondary"
            disabled={busy || drafted}
            onClick={() =>
              start(async () => {
                const r = await addShareToDraft(link.id);
                if (r.ok) {
                  setDrafted(true);
                  notify("success", r.message ?? "Added to a draft.");
                } else notify("error", r.error);
              })
            }
          >
            <MessageSquarePlus size={16} aria-hidden /> {drafted ? "In a draft" : "Add to draft"}
          </Button>
        )}
      </div>
    </li>
  );
}
