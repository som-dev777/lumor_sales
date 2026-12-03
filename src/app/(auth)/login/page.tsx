import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/components/auth/AuthForm.module.scss";
import { LoginForm } from "@/components/auth/LoginForm";
import { RedirectIfSignedIn } from "@/components/auth/RedirectIfSignedIn";
import { authorizeResumeUrl, isOAuthLogin } from "@/lib/mcp/oauth-query";

export const metadata: Metadata = { title: "Log in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (typeof v === "string") query.set(k, v);
  }
  // Claude connecting (F31): the authorize step sent the person here to sign in first.
  const oauth = isOAuthLogin(query);
  return (
    <>
      <Suspense fallback={null}>
        <RedirectIfSignedIn resume={oauth ? authorizeResumeUrl(query) : null} />
      </Suspense>
      {oauth && <p className={styles.intro}>Log in to connect Claude to your Sales Hub.</p>}
      <Suspense fallback={<p>Loading…</p>}>
        <LoginForm />
      </Suspense>
    </>
  );
}
