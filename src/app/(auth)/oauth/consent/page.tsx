import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/components/auth/AuthForm.module.scss";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { ConsentForm } from "@/components/mcp/ConsentForm";
import { Alert } from "@/components/ui/Alert";
import { getDb } from "@/lib/db/client";
import { requireUser } from "@/lib/session";
import { clientName, CONNECT_REFUSED_MESSAGE, mayConnect } from "@/server/mcp/grants";

export const metadata: Metadata = { title: "Allow Claude" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// Where the authorize step sends a signed-in user to allow an app in (F31, D-067).
export default function ConsentPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Consent searchParams={searchParams} />
    </Suspense>
  );
}

async function Consent({ searchParams }: Props) {
  const viewer = await requireUser();
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (typeof v === "string") query.set(k, v);
  }
  const clientId = query.get("client_id");
  const name = clientId ? await clientName(getDb(), clientId) : null;

  if (!clientId || !query.get("sig") || !name) {
    return (
      <>
        <h1 className={styles.title}>Connect an app</h1>
        <div className={styles.stack}>
          <Alert tone="error">
            This link is incomplete or has expired. Start again from Claude.
          </Alert>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className={styles.title}>Allow {name} to read and update your Sales Hub data</h1>
      <p className={styles.intro}>
        {name} will act as you ({viewer.email}): it can search and read people, companies and plans,
        and log activity, save research and drafts, create people, companies and plans, exactly as
        you can in Sales Hub. Every change is in the Audit Log. You can revoke access any time in
        Settings → Connected apps.
      </p>
      {mayConnect(viewer) ? (
        <ConsentForm oauthQuery={query.toString()} />
      ) : (
        <div className={styles.stack}>
          <Alert tone="error">{CONNECT_REFUSED_MESSAGE}</Alert>
          <LogoutButton variant="secondary" />
        </div>
      )}
    </>
  );
}
