import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { urlOnRequestHost } from "@/lib/auth-redirect";
import { isAppPath } from "@/lib/app-routes";

/**
 * Inline allowlist check for Edge Runtime compatibility. Mirrors src/lib/allowlist.ts:
 * PUBLIC_SIGNUP=true (the customer-facing switch) admits any signed-in user;
 * otherwise the ALLOWED_EMAILS beta list applies and an empty list denies everyone.
 */
function isAllowedEmail(email: string | undefined | null): boolean {
  if ((process.env.PUBLIC_SIGNUP ?? "").trim().toLowerCase() === "true") return Boolean(email && email.includes("@"));
  const raw = process.env.ALLOWED_EMAILS ?? "";
  const allowed = new Set(raw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  if (allowed.size === 0) return false;
  if (!email) return false;
  return allowed.has(email.toLowerCase());
}

// Public marketing + crawler surfaces. Anything else requires a session (and the gate above).
// 2026-09-08: /blog, /discover, /sitemap.xml and /robots.txt were missing, so Google was
// bounced to /login for every one of them.
// 2026-09-10: /about added (HeyCatch item 2); it used to bounce to /login.
// 2026-09-14: /vs added (HeyCatch action plan compare pages). Same failure mode
// as /blog and /about: public marketing pages bounced every visitor AND every
// crawler to /login. Any new public route must be added here or it is invisible.
// 2026-09-25: /partners (creator program apply page) and /r/<slug> (creator share links).
// 2026-10-03: /mcp (ChatGPT app endpoint; bearer tokens, never cookies), /.well-known/
// (OAuth discovery for ChatGPT), /chatgpt (public explainer pages).
// 2026-11-11: /agents.md (instructions an AI assistant reads to connect; the route
// itself 404s while CHATGPT_APP_MCP is off).
// 2026-11-14: /<key>.txt is the IndexNow key file (public by design; see scripts/indexnow-ping.mjs).
// 2026-11-14: /llms.txt and /llms-full.txt (SEO/GEO plan). The matcher below does
// not exclude .txt, so without these entries both 404 for every crawler.
// 2026-12-12: /gift (buy a gift, guest checkout), /gift/thanks (the giver's code)
// and /redeem (asks the recipient to sign in itself, keeping the code in the link).
const PUBLIC_PATHS = ["/", "/gift", "/redeem", "/login", "/auth/callback", "/auth/confirm", "/unauthorized", "/landing-v2", "/pricing", "/about", "/blog", "/discover", "/vs", "/partners", "/sitemap.xml", "/robots.txt", "/mcp", "/chatgpt", "/agents.md", "/llms.txt", "/llms-full.txt", "/37914b4d2ff2dd4260d62c0be0a12eaa.txt"];
// Generated social-card images (src/app/**/opengraph-image.tsx) are served at
// /opengraph-image?<hash>; crawlers fetch them anonymously, so prefix-match them.
const PUBLIC_PREFIXES = ["/api/", "/gift/", "/.well-known/", "/chatgpt/", "/legal/", "/blog/", "/vs/", "/r/", "/opengraph-image", "/twitter-image", "/pricing/opengraph-image", "/pricing/twitter-image"];
// Signed-in app routes (src/lib/app-routes.ts): an anonymous visitor there goes to
// /login?next=...; any other unknown path gets a real 404 (see below).

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Local-only preview harnesses (src/app/dev/*) bypass auth in development. The
  // pages themselves 404 in production, and this branch never runs there.
  if (process.env.NODE_ENV === "development" && pathname.startsWith("/dev/")) {
    return NextResponse.next();
  }

  // Allow public paths, API routes, and the public legal / blog pages
  if (PUBLIC_PATHS.some((p) => pathname === p) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    // For root path, check if user is authenticated → redirect to dashboard
    if (pathname === "/") {
      let response = NextResponse.next({ request: { headers: request.headers } });
      const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          cookies: {
            getAll() { return request.cookies.getAll(); },
            setAll(cookiesToSet) {
              cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
              response = NextResponse.next({ request: { headers: request.headers } });
              cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
            },
          },
        }
      );
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        return NextResponse.redirect(urlOnRequestHost(request, "/dashboard"));
      }
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({
            request: { headers: request.headers },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    // Not an app route either: rewrite to a path no route can match (underscore
    // folders are private in the App Router) so Next renders not-found.tsx, 404.
    if (!isAppPath(pathname)) {
      return NextResponse.rewrite(new URL("/_not-found-public", request.url));
    }
    const login = urlOnRequestHost(request, "/login");
    // The OAuth consent page carries its authorization_id in the query string;
    // dropping it on the way through login would break the ChatGPT account link.
    login.searchParams.set("next", pathname.startsWith("/oauth/") ? `${pathname}${request.nextUrl.search}` : pathname);
    return NextResponse.redirect(login);
  }

  // Require a confirmed email — an unconfirmed Supabase session otherwise passes here.
  if (!user.email_confirmed_at) {
    const login = urlOnRequestHost(request, "/login");
    login.searchParams.set("error", "confirm_email");
    return NextResponse.redirect(login);
  }

  // Beta allowlist — bounce users not on the approved list
  if (!isAllowedEmail(user.email)) {
    return NextResponse.redirect(urlOnRequestHost(request, "/unauthorized"));
  }

  return response;
}

export const config = {
  matcher: [
    // Match all routes except static files, API routes, the Google
    // site-verification file (must be publicly fetchable by Google's crawler),
    // and Vercel's own /_vercel/* paths (2026-11-25: Web Analytics loads
    // /_vercel/insights/script.js and posts page views there; run through the
    // middleware, an anonymous visitor's request would be rewritten to a 404).
    "/((?!_next/static|_next/image|_vercel/|favicon.ico|api/|google3076b7654c75013e\\.html|.*\\.mp4$|.*\\.webm$|.*\\.jpg$|.*\\.png$|.*\\.webp$|.*\\.svg$|.*\\.ico$).*)",
  ],
};
