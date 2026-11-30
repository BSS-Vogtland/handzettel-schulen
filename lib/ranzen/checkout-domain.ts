import { z } from "zod";
import { customerSchema, fulfillmentSchema, currentOrderQuote } from "./order-domain.ts";
import { cachedDraftSchema } from "./cart.ts";
import type { Catalog } from "./domain.ts";
export const checkoutSchema=z.object({completionId:z.uuid(),customer:customerSchema,draft:cachedDraftSchema.shape.draft,fulfillment:fulfillmentSchema,confirmed:z.string().max(64).optional()}).strict();
export type Checkout=z.infer<typeof checkoutSchema>;
export type OrderPayment = { cents: number; at: string; actor: string; reference: string };
export type StoredOrder={id:string;number:string;createdAt:string;createdBy:string;customer:z.infer<typeof customerSchema>;lines:ReturnType<typeof currentOrderQuote>["lines"];totalCents:number;paidAt:string|null;paidBy:string|null;revision:number;payment:OrderPayment|null};
export function orderQuote(input:Checkout,catalog:Catalog){return currentOrderQuote(input.draft,catalog,input.fulfillment);}
