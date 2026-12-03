import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "@/components/auth/AuthForm.module.scss";
import { LoginForm } from "@/components/auth/LoginForm";
import { RedirectIfSignedIn } from "@/components/auth/RedirectIfSignedIn";
import { authorizeResumeUrl, isOAuthLogin } from "@/lib/mcp/oauth-query";

export const metadata: Metadata = { title: "Log in" };

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Signed in already → into the app, or (Claude connecting, F31) back to the authorize step. */
async function SignedInOrOAuth({ searchParams }: { searchParams: Search }) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (typeof v === "string") query.set(k, v);
  }
  const oauth = isOAuthLogin(query);
  return (
    <>
      <RedirectIfSignedIn resume={oauth ? authorizeResumeUrl(query) : null} />
      {oauth && <p className={styles.intro}>Log in to connect Claude to your Sales Hub.</p>}
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <Suspense fallback={null}>
        <SignedInOrOAuth searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p>Loading…</p>}>
        <LoginForm />
      </Suspense>
    </>
  );
}
