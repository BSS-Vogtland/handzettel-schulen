import { z } from "zod";
import { prepareDraft, RanzenError, type Catalog, type Draft, type DraftLine } from "./domain.ts";

export const customerSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.email().max(254),
  phone: z.string().trim().max(80).default(""),
  note: z.string().trim().max(2000).default(""),
}).strict();
export const fulfillmentSchema = z.array(z.object({
  lineId: z.uuid(), immediate: z.number().int().min(0).max(99),
}).strict()).min(1).max(100);
export type OrderLine = DraftLine & { immediate: number; pickup: number; issuedImmediate: number; readyPickup: number; issuedPickup: number };
export type OrderAudit = { action: string; actor: string; at: string };
export type OrderState = { paidAt: string | null; paidBy: string | null; lines: OrderLine[]; audit: OrderAudit[]; events: Array<{ kind: "confirmation" | "pickup"; at: string }> };

/** Always rebuild from current catalog; old draft snapshots are never accepted as prices. */
export function currentOrderQuote(draft: Draft, catalog: Catalog, fulfillment: unknown) {
  if (!draft.lines.length) throw new RanzenError("Der Warenkorb ist leer.");
  const selections = fulfillmentSchema.parse(fulfillment);
  if (selections.length !== draft.lines.length || new Set(selections.map(s => s.lineId)).size !== selections.length)
    throw new RanzenError("Übergabeart für jede Position genau einmal angeben.");
  const fresh = prepareDraft({ id: draft.id, revision: 0, title: draft.title,
    lines: draft.lines.map(({ lineId, productId, quantity, parentLineId }) => ({ lineId, productId, quantity, parentLineId })),
  }, catalog, null);
  const lines: OrderLine[] = fresh.lines.map(line => {
    const selection = selections.find(s => s.lineId === line.lineId);
    if (!selection || selection.immediate > line.quantity) throw new RanzenError("Ungültige Aufteilung der Übergabemengen.");
    return { ...line, immediate: selection.immediate, pickup: line.quantity - selection.immediate,
      issuedImmediate: 0, readyPickup: 0, issuedPickup: 0 };
  });
  const changes = fresh.lines.flatMap(line => {
    const old = draft.lines.find(previous => previous.lineId === line.lineId);
    return JSON.stringify(old?.snapshot) === JSON.stringify(line.snapshot) ? [] : [{ lineId: line.lineId, before: old?.snapshot, after: line.snapshot }];
  });
  return { lines, totalCents: fresh.totalCents, changes };
}
export function requireConfirmedQuote(confirmed: string, actual: string) {
  if (!confirmed || confirmed !== actual) throw new RanzenError("Die Zusammenstellung wurde geändert. Aktuellen Stand erneut prüfen und ausdrücklich bestätigen.", 409);
}
export function pickupReady(state: OrderState) {
  const remaining = state.lines.filter(line => line.pickup > line.issuedPickup);
  return remaining.length > 0 && remaining.every(line => line.readyPickup >= line.pickup);
}
export function completelyIssued(state: OrderState) {
  return state.lines.length > 0 && state.lines.every(line => line.issuedImmediate === line.immediate && line.issuedPickup === line.pickup);
}
const actionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("paid") }).strict(),
  z.object({ kind: z.literal("pickupMail") }).strict(),
  z.object({ kind: z.literal("quantities"), lineId: z.uuid(), issuedImmediate: z.number().int().min(0), readyPickup: z.number().int().min(0), issuedPickup: z.number().int().min(0) }).strict(),
]);
/** Pure transition; persistence must commit state, audit and events atomically. */
export function transitionOrder(previous: OrderState, input: unknown, actor: string, at: string): OrderState {
  if (!actor.trim() || !Number.isFinite(Date.parse(at))) throw new RanzenError("Benutzer und Zeitpunkt fehlen.");
  const action = actionSchema.parse(input), next = structuredClone(previous);
  const event = (kind: "confirmation" | "pickup") => {
    if (!next.events.some(item => item.kind === kind)) next.events.push({ kind, at });
  };
  if (action.kind === "paid") {
    if (next.paidAt) return next;
    next.paidAt = at; next.paidBy = actor; event("confirmation");
  } else if (action.kind === "pickupMail") {
    if (!next.paidAt) throw new RanzenError("Zuerst die vollständige Zahlung mit der Messekasse abgleichen.");
    if (!pickupReady(next)) throw new RanzenError("Die noch abzuholende Ware liegt nicht vollständig bereit.");
    if (next.events.some(item => item.kind === "pickup")) return next;
    event("pickup");
  } else {
    const line = next.lines.find(item => item.lineId === action.lineId);
    if (!line) throw new RanzenError("Position nicht gefunden.", 404);
    if (action.issuedImmediate > line.immediate || action.readyPickup > line.pickup || action.issuedPickup > action.readyPickup)
      throw new RanzenError("Ausgabe oder bereitgelegte Menge überschreitet die vorgesehene Menge.");
    if (action.issuedImmediate < line.issuedImmediate || action.readyPickup < line.readyPickup || action.issuedPickup < line.issuedPickup)
      throw new RanzenError("Bestätigte Mengen können hier nicht rückwirkend reduziert werden.");
    if (!next.paidAt && (action.issuedImmediate > line.issuedImmediate || action.issuedPickup > line.issuedPickup))
      throw new RanzenError("Vor der Warenausgabe zuerst die Zahlung bestätigen.");
    if (action.issuedImmediate === line.issuedImmediate && action.readyPickup === line.readyPickup && action.issuedPickup === line.issuedPickup) return next;
    line.issuedImmediate = action.issuedImmediate; line.readyPickup = action.readyPickup; line.issuedPickup = action.issuedPickup;
  }
  next.audit.push({ action: JSON.stringify(action), actor, at });
  return next;
}
