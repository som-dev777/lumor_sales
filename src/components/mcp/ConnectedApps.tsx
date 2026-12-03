"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { revokeApp } from "@/server/actions/mcp";
import styles from "./ConnectedApps.module.scss";

export type ConnectedAppRow = {
  clientId: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
};

/** Settings → Connected apps: the apps you've allowed, each with Revoke (F31). */
export function ConnectedApps({ apps }: { apps: ConnectedAppRow[] }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  function revoke(clientId: string) {
    setBusy(clientId);
    start(async () => {
      const result = await revokeApp(clientId);
      setNotice(
        result.ok
          ? { ok: true, text: result.message ?? "Done." }
          : { ok: false, text: result.error },
      );
      setBusy(null);
    });
  }

  return (
    <div className={styles.wrap}>
      {notice && <Alert tone={notice.ok ? "success" : "error"}>{notice.text}</Alert>}
      {apps.length === 0 ? (
        <p className={styles.empty}>
          No apps connected. To connect Claude, add the connector in Claude (see the README: Connect
          Claude).
        </p>
      ) : (
        <ul className={styles.list}>
          {apps.map((a) => (
            <li key={a.clientId} className={styles.row}>
              <div>
                <p className={styles.name}>{a.name}</p>
                <p className={styles.meta}>
                  Connected {a.connectedAt}
                  {a.lastUsedAt ? ` · last signed in ${a.lastUsedAt}` : ""}
                </p>
              </div>
              <Button
                variant="danger"
                loading={pending && busy === a.clientId}
                disabled={pending}
                onClick={() => revoke(a.clientId)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
