// Fast first check on every page request: no login cookie → go to /login.
// This is only a shortcut. The real checks (valid session, active account, permissions)
// happen on the server in requireUser() and assertCan().
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/** Pages anyone can open without being signed in. */
const PUBLIC_PATHS = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/disabled",
  "/book",
  "/booking",
];
// "/api/cron/" checks its own secret (CRON_SECRET) instead of a login (F19). "/book/" and
// "/booking/" are the public booking pages (F22): checked against the link or private code.
// "/api/calendly/" checks Calendly's signature instead (F27). The MCP connector (F31) checks
// its own OAuth access token on "/api/mcp"; "/api/auth/" and "/.well-known/" are the OAuth
// sign-in and discovery endpoints Claude calls before it has a token. "/d/" and "/k/" are the
// Content Library's viewer pages and their files (F32): the link itself is checked.
const PUBLIC_PREFIXES = [
  "/register/",
  "/api/cron/",
  "/api/calendly/",
  "/book/",
  "/booking/",
  "/api/mcp",
  "/api/auth/",
  "/.well-known/",
  "/d/",
  "/k/",
  // Viewer pages report what happens (F32 phase 3); the link is the key.
  "/api/content/events",
];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublic(pathname) || getSessionCookie(request)) return NextResponse.next();

  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Every page except Next.js internals and files with an extension (logo, favicon…).
  matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"],
};
