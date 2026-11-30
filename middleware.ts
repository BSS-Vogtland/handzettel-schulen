import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "./app/lib/adminAuth";
import { hostedRanzenPath } from "./lib/ranzen/hosted-test";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

function isLoginOrLogoutPath(pathname: string) {
  return (
    pathname === "/admin/login" ||
    pathname.startsWith("/admin/login/") ||
    pathname === "/api/admin/login" ||
    pathname === "/api/admin/logout"
  );
}

function createLoginRedirect(request: NextRequest) {
  const isRanzen = request.nextUrl.pathname === "/admin/ranzen" || request.nextUrl.pathname.startsWith("/admin/ranzen/");
  const loginUrl = new URL("/admin/login", isRanzen && process.env.RANZEN_APP_ORIGIN ? process.env.RANZEN_APP_ORIGIN : request.url);
  const targetPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;

  loginUrl.searchParams.set("next", targetPath);

  return NextResponse.redirect(loginUrl);
}

const LEXWARE_NO_STORE_ADMIN_ROUTE =
  /^\/api\/admin\/lexware\/invoices\/[^/]+\/(?:production-write-permit|activate-production-job|claim-production-job|expire-production-permit|reissue-production-permit|recover-external-result|pdf-audit|prepare-pdf|enqueue-mail|activate-mail|process-mail)$/;

function requiresNoStoreApiUnauthorizedResponse(pathname: string) {
  return (
    pathname === "/api/admin/paypal/runtime-readiness" ||
    LEXWARE_NO_STORE_ADMIN_ROUTE.test(pathname)
  );
}

function createApiUnauthorizedResponse(pathname: string) {
  const response = NextResponse.json(
    {
      ok: false,
      message: "Admin-Sitzung abgelaufen oder nicht angemeldet.",
    },
    { status: 401 }
  );

  if (requiresNoStoreApiUnauthorizedResponse(pathname)) {
    response.headers.set("Cache-Control", "no-store");
  }

  return response;
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (process.env.RANZEN_HOSTED_TEST === "1") {
    if (pathname === "/") return NextResponse.redirect(new URL("/ranzenmesse", request.url));
    if (!hostedRanzenPath(pathname)) return new NextResponse("Diese Route ist in der Ranzen-Testumgebung nicht verfügbar.", { status: 404 });
  }
  if (pathname !== "/admin" && !pathname.startsWith("/admin/") &&
      pathname !== "/api/admin" && !pathname.startsWith("/api/admin/")) return NextResponse.next();

  if (isLoginOrLogoutPath(pathname)) {
    return NextResponse.next();
  }

  const adminUser = process.env.ADMIN_USER;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminUser || !adminPassword) {
    return new NextResponse(
      "Admin-Zugang ist nicht konfiguriert. Bitte ADMIN_USER und ADMIN_PASSWORD setzen.",
      {
        status: 500,
      }
    );
  }

  const sessionToken = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const isAuthenticated = await verifyAdminSessionToken(sessionToken);

  if (isAuthenticated) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/admin/")) {
    return createApiUnauthorizedResponse(pathname);
  }

  return createLoginRedirect(request);
}
