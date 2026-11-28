import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/session";
import { buildAuthorizeUrl } from "@/lib/sso";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const state = crypto.randomUUID().replaceAll("-", "");

  // Remember where the user was heading so login returns to the same wiki page.
  let returnTo = request.nextUrl.searchParams.get("returnTo") ?? "/";
  if (!returnTo.startsWith("/") || returnTo.startsWith("//") || returnTo.includes("..")) {
    returnTo = "/";
  }
  const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
  if (BASE_PATH && (returnTo === BASE_PATH || returnTo.startsWith(BASE_PATH + "/"))) {
    returnTo = returnTo.slice(BASE_PATH.length) || "/";
  }

  const authorizeUrl = buildAuthorizeUrl(state);
  const res = NextResponse.redirect(authorizeUrl);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    secure: process.env.COOKIE_SECURE === "true",
  });
  res.cookies.set("wikidocs_oauth_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 1800 });
  res.cookies.set("wikidocs_return_to", returnTo, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 1800 });
  // Marks that an OAuth round-trip just started. WikiShell uses it as a
  // cooldown so a failing/denied silent sign-in can't loop the browser.
  res.cookies.set("wikidocs_auto_signin", "1", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 });
  return res;
}
