import { NextRequest } from "next/server";
import { z } from "zod";
import { authorizeRanzen, failure, json, readJson } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import { changeCatalog, RanzenError } from "@/lib/ranzen/domain";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() {
  try { await authorizeRanzen(); return json(await (await repository()).catalog()); } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const actor = await authorizeRanzen(request);
    const input = z.object({ revision: z.number().int().min(0), operation: z.unknown() }).strict().parse(await readJson(request));
    const store = await repository();
    const current = await store.catalog();
    if (current.revision !== input.revision) throw new RanzenError("Der Katalog wurde inzwischen geändert. Bitte neu laden.", 409);
    const changed = changeCatalog(current.data, input.operation);
    const saved = await store.saveCatalog(current.revision, changed.catalog, actor);
    return json({ ...saved, changedId: changed.changedId });
  } catch (error) { return failure(error); }
}
