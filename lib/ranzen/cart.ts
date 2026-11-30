import { z } from "zod";
import { RANZEN_CART_KEY, RANZEN_WORKSPACE_KEY, lineRequestSchema, snapshotSchema, totalCents, type Draft } from "./domain.ts";
export const cachedDraftSchema = z.object({
  draft: z.object({
    id: z.uuid(), revision: z.number().int().min(0), title: z.string().max(100),
    status: z.literal("draft"), updatedAt: z.string(),
    lines: z.array(lineRequestSchema.extend({ snapshot: snapshotSchema })).max(100),
    totalCents: z.number().int().min(0),
  }).strict(),
  dirty: z.boolean(),
}).strict();
export type DraftCache = z.infer<typeof cachedDraftSchema>;
export function getRanzenWorkspace(storage: Pick<Storage, "getItem" | "setItem">): string {
  const old = storage.getItem(RANZEN_WORKSPACE_KEY);
  if (old && z.uuid().safeParse(old).success) return old;
  const created = crypto.randomUUID();
  storage.setItem(RANZEN_WORKSPACE_KEY, created);
  return created;
}
export function readRanzenCart(storage: Pick<Storage, "getItem">, workspace: string): DraftCache | null {
  const raw = storage.getItem(RANZEN_CART_KEY + ":" + workspace);
  if (!raw) return null;
  try {
    const parsed = cachedDraftSchema.parse(JSON.parse(raw));
    parsed.draft.totalCents = totalCents(parsed.draft.lines);
    return parsed;
  } catch { return null; }
}
export function writeRanzenCart(storage: Pick<Storage, "setItem">, workspace: string, draft: Draft, dirty: boolean) {
  storage.setItem(RANZEN_CART_KEY + ":" + workspace, JSON.stringify(cachedDraftSchema.parse({ draft, dirty })));
}
export function freshDraft(): Draft {
  return { id: crypto.randomUUID(), revision: 0, title: "Messeentwurf " + new Date().toLocaleString("de-DE"), status: "draft", lines: [], totalCents: 0, updatedAt: "" };
}
