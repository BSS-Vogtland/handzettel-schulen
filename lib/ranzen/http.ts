import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { z } from "zod";
import { ADMIN_SESSION_COOKIE, getVerifiedAdminSession, getAdminAuditActorForUsername } from "@/app/lib/adminAuth";
import { RanzenError } from "./domain.ts";
import { mutationOriginMatches } from "./origin.ts";

export async function authorizeRanzen(request?: NextRequest) {
  const store = await cookies();
  const session = await getVerifiedAdminSession(store.get(ADMIN_SESSION_COOKIE)?.value);
  if (!session) throw new RanzenError("Bitte mit dem bestehenden Admin-Zugang anmelden.", 401);
  if (request && !["GET", "HEAD"].includes(request.method)) {
    if (!mutationOriginMatches(request.headers.get("origin"), request.nextUrl.origin, process.env.RANZEN_APP_ORIGIN))
      throw new RanzenError("Anfrage stammt nicht aus dieser Anwendung.", 403);
  }
  return getAdminAuditActorForUsername(session.username).actorReference;
}
export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export function failure(error: unknown) {
  if (error instanceof RanzenError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError) return json({ error: error.issues.map(i => i.path.join(".") + ": " + i.message).join(" · ") }, 400);
  return json({ error: "Die Aktion konnte nicht abgeschlossen werden. Bitte erneut versuchen; es wurde keine erfolgreiche Speicherung bestätigt." }, 500);
}
export async function readJson(request: NextRequest) {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new RanzenError("JSON-Anfrage erforderlich.", 415);
  const body = await request.text();
  if (body.length > 2200000) throw new RanzenError("Anfrage ist zu groß.", 413);
  try { return JSON.parse(body) as unknown; } catch { throw new RanzenError("Ungültige JSON-Anfrage."); }
}
export function workspaceHash(request: NextRequest, owner: string) {
  const value = z.uuid().parse(request.headers.get("X-Ranzen-Workspace"));
  return createHash("sha256").update(owner + ":" + value).digest("hex");
}
