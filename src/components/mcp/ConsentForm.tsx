"use client";

import { useState, useTransition } from "react";
import styles from "@/components/auth/AuthForm.module.scss";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { decideConsent } from "@/server/actions/mcp";

/** Allow / Deny for an app asking to connect (F31). */
export function ConsentForm({ oauthQuery }: { oauthQuery: string }) {
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  function decide(accept: boolean) {
    setChoice(accept);
    setError(null);
    start(async () => {
      // The exact signed query from the address bar: re-encoding it would break the signature.
      const raw = window.location.search.slice(1);
      const result = await decideConsent({ accept, oauthQuery: raw || oauthQuery });
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <div className={styles.stack}>
      {error && <Alert tone="error">{error}</Alert>}
      <Button
        fullWidth
        loading={pending && choice === true}
        disabled={pending}
        onClick={() => decide(true)}
      >
        Allow
      </Button>
      <Button
        variant="secondary"
        fullWidth
        loading={pending && choice === false}
        disabled={pending}
        onClick={() => decide(false)}
      >
        Deny
      </Button>
    </div>
  );
}
