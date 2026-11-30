import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { authorizeRanzen, failure, json, readJson } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import { checkoutSchema, orderQuote, type StoredOrder } from "@/lib/ranzen/checkout-domain";
import { managementRequest, orderFilterSchema, transitionManagement, type OrderHistory } from "@/lib/ranzen/order-management";
import { RanzenError } from "@/lib/ranzen/domain";
import { ranzenMailMode } from "@/lib/ranzen/mail-server";
export const dynamic="force-dynamic";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function GET(request: NextRequest) {
  try {
    await authorizeRanzen();
    const store = await repository();
    const params = request.nextUrl.searchParams;
    const id = params.get("id");
    if (!id) {
      const query = z.string().trim().max(160).parse(params.get("q") ?? "");
      const filter = orderFilterSchema.parse(params.get("filter") ?? "all");
      return json({ orders: await store.orderRpc("ranzen_order_search", { p_query: query, p_filter: filter }) });
    }
    const order = await store.orderRpc("ranzen_order_lookup", { p_id: z.uuid().parse(id) }) as StoredOrder | null;
    if (!order) throw new RanzenError("Auftrag nicht gefunden.", 404);
    const history = await store.orderRpc("ranzen_order_history", { p_id: order.id }) as OrderHistory[];
    return json({ order, history: history.filter(entry => entry.revision <= order.revision) });
  } catch (error) { return failure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await authorizeRanzen(request);
    const { orderId, actionId, revision, operation } = managementRequest.parse(await readJson(request));
    const store = await repository();
    const order = await store.orderRpc("ranzen_order_lookup", { p_id: orderId }) as StoredOrder | null;
    if (!order || order.id !== orderId.toLowerCase()) throw new RanzenError("Auftrag nicht gefunden.", 404);
    const next = order.revision === revision ? transitionManagement(order, operation, actor, new Date().toISOString()) : null;
    const outcome = await store.orderRpc("ranzen_order_apply_with_mail", {
      p_id: orderId, p_action_id: actionId, p_revision: revision, p_actor: actor, p_action: operation, p_next: next, p_mode: ranzenMailMode(order),
    }) as { result: "missing" | "id_conflict" | "stale" | "ok"; order?: StoredOrder };
    if (outcome.result === "missing") throw new RanzenError("Auftrag nicht gefunden.", 404);
    if (outcome.result === "id_conflict") throw new RanzenError("Diese Aktions-ID wurde bereits mit anderen Angaben verwendet.", 409);
    if (outcome.result === "stale") return json({
      error: "Der Auftrag wurde inzwischen geändert. Der aktuelle Stand wurde geladen. Mengen und Auswahl bitte erneut prüfen.",
      order: outcome.order,
    }, 409);
    const history = await store.orderRpc("ranzen_order_history", { p_id: order.id }) as OrderHistory[];
    return json({ order: outcome.order, history: history.filter(entry => entry.revision <= outcome.order!.revision) });
  } catch (error) { return failure(error); }
}
export async function POST(request:NextRequest){try{
 const owner=await authorizeRanzen(request),input=checkoutSchema.parse(await readJson(request)),store=await repository();
 const fingerprint=hash({owner,completionId:input.completionId,customer:input.customer,draft:input.draft,fulfillment:input.fulfillment,confirmed:input.confirmed||""});
 if(input.confirmed){const prior=await store.orderRpc("ranzen_order_lookup",{p_id:input.completionId}) as {requestHash?:string}|null;if(prior){if(prior.requestHash!==fingerprint)throw new RanzenError("Diese Abschluss-ID wurde bereits mit anderen Angaben verwendet.",409);return json({order:prior});}}
 const catalog=await store.catalog(),quote=orderQuote(input,catalog.data),token=hash({customer:input.customer,lines:quote.lines,totalCents:quote.totalCents,revision:catalog.revision});
 if(!input.confirmed)return json({quote,token});
 if(input.confirmed!==token)throw new RanzenError("Katalog oder Angaben wurden geändert. Zusammenstellung erneut prüfen und bestätigen.",409);
 const data={customer:input.customer,lines:quote.lines,totalCents:quote.totalCents,paidAt:null,paidBy:null};
 const order=await store.orderRpc("ranzen_order_create",{p_id:input.completionId,p_owner:owner,p_hash:fingerprint,p_revision:catalog.revision,p_data:data});return json({order});
}catch(error){return failure(error);}}
