import { z } from "zod";
import type { OrderPayment, StoredOrder } from "./checkout-domain.ts";
import { RanzenError } from "./domain.ts";
import type { OrderLine } from "./order-domain.ts";

const reference = z.string().trim().max(100);
const reason = z.string().trim().min(1).max(500);
const quantity = z.number().int().min(0).max(99);
const selections = z.array(z.object({ lineId: z.uuid(), quantity: quantity.min(1) }).strict()).min(1).max(100)
  .refine(items => new Set(items.map(item => item.lineId)).size === items.length, "Jede Position nur einmal erfassen.");

const operationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("payment"), reference }).strict(),
  z.object({ kind: z.literal("completeImmediate"), reference }).strict(),
  z.object({ kind: z.literal("issue"), selections }).strict(),
  z.object({ kind: z.literal("ready"), selections }).strict(),
  z.object({ kind: z.literal("pickup"), selections }).strict(),
  z.object({ kind: z.literal("correctPayment"), reason }).strict(),
  z.object({ kind: z.literal("correctQuantities"), reason, lineId: z.uuid(),
    issuedImmediate: quantity, readyPickup: quantity, issuedPickup: quantity }).strict(),
]);

export const managementRequest = z.object({
  orderId: z.uuid(), actionId: z.uuid(), revision: z.number().int().min(0).max(2147483646), operation: operationSchema,
}).strict();

export type ManagementRequest = z.infer<typeof managementRequest>;
export type OrderOperation = z.infer<typeof operationSchema>;
type Quantities = Pick<OrderLine, "issuedImmediate" | "readyPickup" | "issuedPickup">;
type ManagementState = {
  payment: OrderPayment | null;
  quantities: Record<string, Quantities>;
  complete: boolean;
  pickupReady: boolean;
};
export type OrderHistory = {
  id: string; revision: number; actor: string; at: string; action: OrderOperation;
  before: Partial<ManagementState>; after: ManagementState;
};

export const orderFilters = {
  all: "Alle Aufträge", unpaid: "Zahlungsabgleich offen", paid: "Zahlung bestätigt",
  outstanding: "Ausstehende Ware", ready: "Abholbereit", complete: "Vollständig ausgegeben",
} as const;
export const orderFilterSchema = z.enum(["all", "unpaid", "paid", "outstanding", "ready", "complete"]);
export const operationLabels: Record<OrderOperation["kind"], string> = {
  payment: "Zahlung bestätigt", completeImmediate: "Bezahlt und vollständig ausgehändigt",
  issue: "Warenausgabe bestätigt", ready: "Abholware bereitgelegt", pickup: "Abholung bestätigt",
  correctPayment: "Zahlungserfassung korrigiert", correctQuantities: "Mengenerfassung korrigiert",
};

export function remaining(line: OrderLine) {
  const pending = line.quantity - line.issuedImmediate - line.issuedPickup;
  const pickupTarget = Math.min(line.pickup, line.quantity - line.issuedImmediate);
  return {
    pending,
    canIssue: line.quantity - line.issuedImmediate - line.readyPickup,
    missing: pickupTarget - line.readyPickup,
    ready: line.readyPickup - line.issuedPickup,
    pendingPickup: pickupTarget - line.issuedPickup,
  };
}

export function orderProgress(lines: OrderLine[]) {
  const quantities = lines.map(remaining);
  return {
    complete: quantities.every(line => line.pending === 0),
    pickupReady: quantities.some(line => line.pendingPickup > 0) && quantities.every(line => line.missing === 0),
  };
}

export function transitionManagement(order: StoredOrder, operation: OrderOperation, actor: string, at: string): ManagementState {
  const lines = order.lines.map(line => ({ ...line }));
  let payment = order.payment;
  const findLine = (id: string) => {
    const line = lines.find(item => item.lineId === id);
    if (!line) throw new RanzenError("Auftragsposition nicht gefunden.", 404);
    return line;
  };
  const confirmPayment = (reference: string) => ({ cents: order.totalCents, at, actor, reference });
  switch (operation.kind) {
    case "payment":
      if (payment) throw new RanzenError("Diese Zahlung wurde bereits bestätigt.");
      payment = confirmPayment(operation.reference);
      break;
    case "completeImmediate":
      if (lines.some(line => line.readyPickup > 0)) throw new RanzenError("Für diesen Auftrag wurde bereits Abholware erfasst. Mengen einzeln bestätigen.");
      if (payment && lines.every(line => remaining(line).pending === 0)) throw new RanzenError("Zahlung und Ausgabe wurden bereits bestätigt.");
      payment ??= confirmPayment(operation.reference);
      for (const line of lines) line.issuedImmediate = line.quantity;
      break;
    case "issue":
    case "ready":
    case "pickup":
      for (const selection of operation.selections) {
        const line = findLine(selection.lineId);
        const limits = remaining(line);
        if (operation.kind === "issue" && selection.quantity <= limits.canIssue) line.issuedImmediate += selection.quantity;
        else if (operation.kind === "ready" && selection.quantity <= limits.missing) line.readyPickup += selection.quantity;
        else if (operation.kind === "pickup" && selection.quantity <= limits.ready) line.issuedPickup += selection.quantity;
        else throw new RanzenError(`${line.snapshot.name}: Die Menge überschreitet den aktuellen Auftragsstand.`);
      }
      break;
    case "correctPayment":
      if (!payment) throw new RanzenError("Es liegt keine Zahlungsbestätigung zur Korrektur vor.");
      payment = null;
      break;
    case "correctQuantities": {
      const line = findLine(operation.lineId);
      const { issuedImmediate, readyPickup, issuedPickup } = operation;
      if (issuedPickup > readyPickup || readyPickup > line.pickup || issuedImmediate + readyPickup > line.quantity)
        throw new RanzenError("Die korrigierten Mengen überschreiten die bestellte oder bereitgelegte Menge.");
      if (issuedImmediate === line.issuedImmediate && readyPickup === line.readyPickup && issuedPickup === line.issuedPickup)
        throw new RanzenError("Bitte mindestens eine Menge ändern.");
      Object.assign(line, { issuedImmediate, readyPickup, issuedPickup });
      break;
    }
  }
  return {
    payment,
    quantities: Object.fromEntries(lines.map(({ lineId, issuedImmediate, readyPickup, issuedPickup }) =>
      [lineId, { issuedImmediate, readyPickup, issuedPickup }])),
    ...orderProgress(lines),
  };
}
