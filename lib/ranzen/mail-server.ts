import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { SELLER_DETAILS } from "@/app/lib/sellerSettings";
import { readLexwareMailSenderAddress, readLexwareMailTransportConfiguration, sendLexwareInvoiceMailAtMostOnce } from "@/app/lib/lexware/lexwareAtMostOnceMailTransport";
import { resolveLexwareSenderMailbox } from "@/app/lib/lexware/lexwareProductionDeliveryCore";
import type { StoredOrder } from "./checkout-domain";
import { ranzenLogoCid, renderRanzenMail } from "./mail-message";
import type { MailContent, MailMode, MailView } from "./mail-types";
import type { RanzenRepository } from "./repository";
import { smtpAcceptanceOrder, smtpAcceptanceRecipient } from "./hosted-test";

type MailRow = Omit<MailView, "content"> & {
  order_id: string; payment_at: string; lease_token: string; snapshot: StoredOrder; content: MailContent | null;
};
type Delivery = { status: "handed" | "failed" | "unknown"; error?: string; provider?: string };

export function ranzenMailMode(order?: StoredOrder): MailMode {
  if (process.env.RANZEN_HOSTED_TEST === "1") {
    const allowed = smtpAcceptanceOrder(process.env);
    return allowed && (!order || (order.id === allowed && order.customer.email === smtpAcceptanceRecipient)) ? "smtp" : "preview";
  }
  if (process.env.RANZEN_LOCAL_PREVIEW === "1") {
    return process.env.RANZEN_MAIL_MODE === "test" && process.env.RANZEN_APP_ORIGIN === "http://127.0.0.1:4338"
      ? "test" : "preview";
  }
  return process.env.RANZEN_MAIL_MODE === "smtp" ? "smtp" : "preview";
}

function sender(mode: MailMode) {
  if (mode !== "smtp") return SELLER_DETAILS.legalName;
  try { return readLexwareMailSenderAddress(); }
  catch { return `${SELLER_DETAILS.legalName} (Versandabsender noch nicht konfiguriert)`; }
}

export async function listRanzenMail(store: RanzenRepository, order: StoredOrder): Promise<MailView[]> {
  const rows = await store.orderRpc("ranzen_mail_list", { p_id: order.id }) as MailRow[];
  return rows.map(row => {
    const { id, kind, mode, status, recipient, original, actor, created_at, attempts, last_attempt_at, last_error, provider_id, history } = row;
    const useCurrent = status === "preview" || status === "queued";
    const content = (!useCurrent && row.content) || renderRanzenMail(
      useCurrent && order.paidAt === row.payment_at ? order : row.snapshot, kind, sender(mode),
      mode === "smtp" && row.order_id === smtpAcceptanceOrder(process.env),
    );
    return { id, kind, mode, status, recipient, original, actor, created_at, attempts, last_attempt_at, last_error, provider_id, history, content };
  });
}

function testDelivery(row: MailRow): Delivery {
  if (!row.recipient.endsWith("@example.invalid")) return { status: "failed", error: "Testadapter akzeptiert nur example.invalid." };
  if (row.recipient.startsWith("ranzen-fail+") && row.attempts === 0)
    return { status: "failed", error: "Testadapter: Nachricht eindeutig abgelehnt." };
  if (row.recipient.startsWith("ranzen-unknown+"))
    return { status: "unknown", error: "Testadapter: Annahme nach Timeout unklar." };
  return { status: "handed", provider: `test-${row.id}` };
}

async function smtpDelivery(row: MailRow, content: MailContent & { messageId: string }, transport: Awaited<ReturnType<typeof prepareSmtp>>): Promise<Delivery> {
  const { configuration, logo, mailbox } = transport;
  try {
    const result = await sendLexwareInvoiceMailAtMostOnce({
      to: row.recipient, subject: content.subject, text: content.text, html: content.html,
      envelope: { from: mailbox.email, to: [row.recipient] },
      replyTo: content.replyTo, messageId: content.messageId,
      attachments: [{ filename: "BSS.png", content: logo, cid: ranzenLogoCid, contentDisposition: "inline", contentType: "image/png" }],
    }, configuration);
    if (!result.accepted.length) return { status: "failed", error: "Der Versanddienst hat den Empfänger abgelehnt." };
    const provider = result.response.match(/\bqueued as\s+([A-Za-z0-9._-]+)/i)?.[1];
    return { status: "handed", provider };
  } catch (error) {
    const smtp = error as { responseCode?: number; code?: string };
    if ((smtp.responseCode && smtp.responseCode >= 400 && smtp.responseCode < 600) || smtp.code === "EAUTH") {
      const category = smtp.code === "EAUTH" ? "SMTP-Anmeldung" : `SMTP ${smtp.responseCode}`;
      return { status: "failed", error: `Der Versanddienst hat die Nachricht eindeutig abgelehnt (${category}).` };
    }
    return { status: "unknown", error: "Die Annahme durch den Versanddienst ist unklar. Vor erneuter Zusendung prüfen." };
  }
}

async function prepareSmtp() {
  return {
    configuration: readLexwareMailTransportConfiguration(),
    mailbox: resolveLexwareSenderMailbox(process.env),
    logo: await readFile(path.join(process.cwd(), "public", "handzettel-logo.png")),
  };
}

export async function processRanzenMail(store: RanzenRepository) {
  const mode = ranzenMailMode();
  if (mode === "preview") return [];
  const acceptance = smtpAcceptanceOrder(process.env);
  let transport: Awaited<ReturnType<typeof prepareSmtp>> | undefined;
  if (mode === "smtp") {
    try { transport = await prepareSmtp(); }
    catch { return ["smtp_configuration_or_logo_unavailable"]; }
  }
  const processOne = async () => {
    const row = (acceptance
      ? await store.orderRpc("ranzen_mail_claim_acceptance", { p_order_id: acceptance })
      : await store.orderRpc("ranzen_mail_claim", { p_mode: mode })) as MailRow | null;
    if (!row) return "empty";
    if (acceptance && (row.order_id !== acceptance || row.recipient !== smtpAcceptanceRecipient || !row.original || row.attempts !== 0)) return "blocked";
    const order = await store.orderRpc("ranzen_order_lookup", { p_id: row.order_id }) as StoredOrder;
    const message = renderRanzenMail(order, row.kind, transport?.mailbox.transportFrom ?? sender(mode), !!acceptance);
    const content = { ...message, replyTo: SELLER_DETAILS.email, messageId: `<ranzen-${row.id}@bss-vogtland.de>` };
    const prepared = await store.orderRpc("ranzen_mail_prepare", {
      p_id: row.id, p_token: row.lease_token, p_revision: order.revision, p_content: content,
    });
    if (prepared !== "send") return prepared;
    const delivery = transport ? await smtpDelivery(row, content, transport) : testDelivery(row);
    const finished = await store.orderRpc("ranzen_mail_finish", {
      p_id: row.id, p_token: row.lease_token, p_status: delivery.status,
      p_error: delivery.error ?? null, p_provider: delivery.provider ?? null,
    });
    return finished ? delivery.status : "unknown";
  };
  const results = await Promise.allSettled(Array.from({ length: 3 }, processOne));
  return results.map(result => result.status === "fulfilled" ? result.value : "deferred");
}
