import { type NextRequest } from "next/server";
import { z } from "zod";
import type { StoredOrder } from "@/lib/ranzen/checkout-domain";
import { authorizeRanzen, failure, json, readJson } from "@/lib/ranzen/http";
import { listRanzenMail, ranzenMailMode } from "@/lib/ranzen/mail-server";
import { orderProgress } from "@/lib/ranzen/order-management";
import { repository } from "@/lib/ranzen/storage";
import { RanzenError } from "@/lib/ranzen/domain";

export const dynamic = "force-dynamic";
const orderId = z.uuid();
const requestSchema = z.object({
  orderId, kind: z.enum(["confirmation", "pickup"]),
  command: z.enum(["notify", "retry", "resolveHanded", "resolveFailed", "resend"]),
  eventId: z.uuid().nullable(), actionId: z.uuid(), reason: z.string().trim().max(500),
}).strict();

async function readOrder(id: string) {
  const store = await repository();
  const order = await store.orderRpc("ranzen_order_lookup", { p_id: id }) as StoredOrder | null;
  if (!order || order.id !== id.toLowerCase()) throw new RanzenError("Auftrag nicht gefunden.", 404);
  return { store, order };
}

export async function GET(request: NextRequest) {
  try {
    await authorizeRanzen();
    const { store, order } = await readOrder(orderId.parse(request.nextUrl.searchParams.get("id")));
    const messages = await listRanzenMail(store, order);
    return json({ messages, mode: ranzenMailMode(order), eligible: !!order.paidAt && orderProgress(order.lines).pickupReady });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await authorizeRanzen(request);
    const input = requestSchema.parse(await readJson(request));
    const { store, order } = await readOrder(input.orderId);
    const outcome = await store.orderRpc("ranzen_mail_command", {
      p_order_id: order.id, p_kind: input.kind, p_command: input.command, p_id: input.eventId,
      p_action_id: input.actionId, p_actor: actor, p_reason: input.reason, p_mode: ranzenMailMode(order),
    });
    if (outcome === "missing") throw new RanzenError("Auftrag oder Nachricht nicht gefunden.", 404);
    if (outcome !== "ok") throw new RanzenError("Die Aktion passt nicht zum aktuellen Auftrags- oder Versandstand. Bitte erneut prüfen.", 409);
    return json({ saved: true });
  } catch (error) { return failure(error); }
}
