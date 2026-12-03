// Better Auth setup (F01, D-010).
//
// Better Auth checks passwords and manages login sessions. Every login action goes through
// our Server Actions, which call `auth.api.*` directly. Creating users, changing roles and
// deactivating happen in our own code with the permission check and writeAudit().
//
// F31 (D-067): Better Auth is also the OAuth 2.1 authorisation server for the MCP connector
// (jwt + mcp + cimd plugins). Only its OAuth endpoints are reachable over the web, through
// src/app/api/auth/[...all]/route.ts (an allowlist); password sign-in stays in Server Actions.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { eq } from "drizzle-orm";
import { awaitingConfirmation } from "@/server/email-verification";
import {
  ACCESS_DISABLED_MESSAGE,
  EMAIL_NOT_CONFIRMED_MESSAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "./auth-rules";
import { getDb, type Db } from "./db/client";
import { mcpResource } from "./mcp/config";
import {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  verification,
} from "./db/schema";
import { appUrl } from "./tokens";

export { ACCESS_DISABLED_MESSAGE };

/**
 * `nextJs: false` is for automated tests, which run outside Next.js and so can't set
 * cookies through Next.
 */
export function createAuth(db: Db, { nextJs = true }: { nextJs?: boolean } = {}) {
  return betterAuth({
    baseURL: appUrl(),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user,
        session,
        account,
        verification,
        jwks,
        oauthClient,
        oauthResource,
        oauthClientResource,
        oauthRefreshToken,
        oauthAccessToken,
        oauthConsent,
        oauthClientAssertion,
      },
    }),
    // The JWT plugin's own /token route isn't needed (the MCP plugin issues tokens).
    disabledPaths: ["/token"],
    emailAndPassword: {
      enabled: true,
      // Invite-only (PRD): Better Auth may never create a user. See also the hook below.
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      // A password reset logs the person out everywhere else.
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // extended at most once a day
    },
    advanced: {
      database: { generateId: "uuid" },
    },
    databaseHooks: {
      user: {
        create: {
          // Backstop for invite-only signup: users are only created by our own code
          // (invite registration and the seed script), never through Better Auth.
          before: async () => {
            throw new APIError("FORBIDDEN", { message: "Sign-up needs an invite from an Admin." });
          },
        },
      },
      session: {
        create: {
          // A deactivated user can't log in, nor one who hasn't confirmed their email yet.
          before: async (newSession) => {
            const [row] = await db
              .select({ active: user.active, emailVerified: user.emailVerified })
              .from(user)
              .where(eq(user.id, newSession.userId));
            if (!row?.active) {
              throw new APIError("FORBIDDEN", { message: ACCESS_DISABLED_MESSAGE });
            }
            if (!row.emailVerified && (await awaitingConfirmation(db, newSession.userId))) {
              throw new APIError("FORBIDDEN", { message: EMAIL_NOT_CONFIRMED_MESSAGE });
            }
          },
        },
      },
    },
    plugins: [
      // F31: signing keys for access tokens; no JWT header on ordinary session calls.
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/oauth/consent",
        resource: mcpResource(),
        // claude.ai registers itself (RFC 7591). Return addresses are checked in the route.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationRequirePKCE: true,
        // Claude Code and MCP Inspector register http://localhost return addresses: native apps.
        clientRegistrationDefaultApplicationType: "infer",
      }),
      // Client ID Metadata Documents (MCP 2026-07-28).
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
      // Must be the last plugin: lets Server Actions set the login cookie.
      ...(nextJs ? [nextCookies()] : []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { lumorAuth?: Auth };

/** The app's Better Auth instance. */
export function getAuth(): Auth {
  globalForAuth.lumorAuth ??= createAuth(getDb());
  return globalForAuth.lumorAuth;
}
