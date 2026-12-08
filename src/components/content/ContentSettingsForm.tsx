"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/SelectField";
import { TextArea } from "@/components/ui/TextArea";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { FORM_FIELD_STATES, type ContentMode, type FormFieldState } from "@/lib/db/enums";
import { saveContentSettings } from "@/server/actions/content";
import { FORM_STATE_LABEL } from "./labels";
import styles from "./content.module.scss";

type FormConfig = { name: FormFieldState; email: FormFieldState; company: FormFieldState };

export type ContentSettingsValues = {
  privacyPolicyUrl: string | null;
  bookingUrl: string | null;
  toolOptions: string[];
  featureOptions: string[];
  otherToolOptions: string[];
  defaultFormConfig: FormConfig;
  defaultMode: ContentMode;
};

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Admin only: Settings → Content (F32, PRD §8.9). Lists are one option per line. */
export function ContentSettingsForm({ initial }: { initial: ContentSettingsValues }) {
  const notify = useToast();
  const [privacy, setPrivacy] = useState(initial.privacyPolicyUrl ?? "");
  const [booking, setBooking] = useState(initial.bookingUrl ?? "");
  const [tools, setTools] = useState(initial.toolOptions.join("\n"));
  const [features, setFeatures] = useState(initial.featureOptions.join("\n"));
  const [others, setOthers] = useState(initial.otherToolOptions.join("\n"));
  const [form, setForm] = useState<FormConfig>(initial.defaultFormConfig);
  const [mode, setMode] = useState<ContentMode>(initial.defaultMode);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();

  const save = () =>
    start(async () => {
      setError(null);
      setFieldErrors({});
      const r = await saveContentSettings({
        privacyPolicyUrl: privacy,
        bookingUrl: booking,
        toolOptions: lines(tools),
        featureOptions: lines(features),
        otherToolOptions: lines(others),
        defaultFormConfig: form,
        defaultMode: mode,
      });
      if (!r.ok) {
        setFieldErrors(r.fieldErrors ?? {});
        return setError(r.error);
      }
      notify("success", r.message ?? "Saved.");
    });

  return (
    <div className={styles.form}>
      {error && <Alert tone="error">{error}</Alert>}
      <div className={styles.grid2}>
        <TextField
          label="Privacy policy URL"
          type="url"
          placeholder="https://"
          value={privacy}
          error={fieldErrors.privacyPolicyUrl}
          hint="Linked under the viewer form: “We'll use this to follow up about Lumor.”"
          onChange={(e) => setPrivacy(e.target.value)}
        />
        <TextField
          label="Booking URL"
          type="url"
          placeholder="https://"
          value={booking}
          error={fieldErrors.bookingUrl}
          hint="Book a call on the end screen, when the sharing rep has no booking link of their own."
          onChange={(e) => setBooking(e.target.value)}
        />
      </div>
      <div className={styles.grid3}>
        <TextArea
          label="Q2 tools (one per line)"
          rows={6}
          value={tools}
          error={fieldErrors.toolOptions}
          hint="“What's your main survey tool today?” Other is always added."
          onChange={(e) => setTools(e.target.value)}
        />
        <TextArea
          label="Q3 features (one per line)"
          rows={6}
          value={features}
          error={fieldErrors.featureOptions}
          hint="“Which of these would help your team most?”"
          onChange={(e) => setFeatures(e.target.value)}
        />
        <TextArea
          label="Q4 extra options (one per line)"
          rows={6}
          value={others}
          error={fieldErrors.otherToolOptions}
          hint="Shown with the tool list (minus the Q2 pick)."
          onChange={(e) => setOthers(e.target.value)}
        />
      </div>
      <fieldset className={styles.fieldset}>
        <legend>Default for new links</legend>
        <div className={styles.grid3}>
          {(["name", "email", "company"] as const).map((f) => (
            <SelectField
              key={f}
              label={f === "name" ? "Name" : f === "email" ? "Email" : "Company"}
              value={form[f]}
              onChange={(e) => setForm({ ...form, [f]: e.target.value as FormFieldState })}
              options={FORM_FIELD_STATES.map((s) => ({ value: s, label: FORM_STATE_LABEL[s] }))}
            />
          ))}
        </div>
        <SelectField
          label="Mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as ContentMode)}
          options={[
            { value: "guided", label: "Guided (click through)" },
            { value: "autoplay", label: "Autoplay (plays itself)" },
          ]}
        />
      </fieldset>
      <div className={styles.formActions}>
        <Button onClick={save} loading={busy}>
          Save settings
        </Button>
      </div>
    </div>
  );
}
