import { NextRequest } from "next/server";
import { z } from "zod";
import { authorizeRanzen, failure, json, readJson, workspaceHash } from "@/lib/ranzen/http";
import { draftRequestSchema, draftWarnings, prepareDraft, RanzenError } from "@/lib/ranzen/domain";
import { repository } from "@/lib/ranzen/storage";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const owner = await authorizeRanzen(), workspace = workspaceHash(request, owner), store = await repository();
    const rawId = request.nextUrl.searchParams.get("id");
    if (!rawId) return json({ drafts: await store.listDrafts(workspace, owner) });
    const id = z.uuid().parse(rawId);
    const draft = await store.draft(id, workspace, owner);
    if (!draft) throw new RanzenError("Entwurf in diesem Arbeitsbereich nicht gefunden.", 404);
    return json({ draft, warnings: draftWarnings(draft, (await store.catalog()).data) });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const owner = await authorizeRanzen(request), workspace = workspaceHash(request, owner), store = await repository();
    const input = draftRequestSchema.parse(await readJson(request));
    const previous = await store.draft(input.id, workspace, owner);
    const catalog = await store.catalog();
    const draft = prepareDraft(input, catalog.data, previous);
    const saved = await store.saveDraft(input.revision, draft, workspace, owner);
    return json({ draft: saved, warnings: draftWarnings(saved, catalog.data) });
  } catch (error) { return failure(error); }
}
