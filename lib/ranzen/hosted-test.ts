const stagingOrigin = "https://wkyhbghuzhhsnpnyqmml.supabase.co";
export const smtpAcceptanceRecipient = "kontakt@bss-vogtland.de";

export function smtpAcceptanceOrder(env: NodeJS.ProcessEnv) {
  const id = env.RANZEN_SMTP_TEST_ORDER;
  return env.RANZEN_HOSTED_TEST === "1" && env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === "preview/ranzenmesse-hosted" && env.RANZEN_MAIL_MODE === "smtp" &&
    id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) ? id : null;
}

export function validateHostedRanzenTest(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_ENV !== "preview" && env.RANZEN_HOSTED_TEST !== "1") return;
  if (env.VERCEL_ENV !== "preview" || env.RANZEN_HOSTED_TEST !== "1" ||
    env.RANZEN_LOCAL_PREVIEW === "1" || (env.RANZEN_MAIL_MODE !== "preview" && !smtpAcceptanceOrder(env)) ||
    env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== stagingOrigin ||
    (env.SUPABASE_URL && env.SUPABASE_URL.replace(/\/$/, "") !== stagingOrigin) ||
    !env.NEXT_PUBLIC_SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY ||
    !env.ADMIN_USER || !env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET || !env.RANZEN_MAIL_CRON_SECRET) {
    throw new Error("Ranzen-Preview: Branch-Konfiguration für die bestätigte Staging-Datenbank fehlt oder ist unzulässig.");
  }
}

export function hostedRanzenPath(pathname: string) {
  return ["/ranzenmesse", "/admin/ranzen", "/api/admin/ranzen", "/api/ranzenmesse"].some(
    root => pathname === root || pathname.startsWith(root + "/"),
  ) || ["/admin/login", "/api/admin/login", "/api/admin/logout", "/api/cron/ranzen-mail",
    "/handzettel-logo.png", "/icon.png", "/icon-192.png", "/icon-512.png", "/apple-icon.png"].includes(pathname);
}
