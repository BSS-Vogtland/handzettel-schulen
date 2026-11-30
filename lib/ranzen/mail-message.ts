import { SELLER_DETAILS } from "../../app/lib/sellerSettings";
import type { StoredOrder } from "./checkout-domain";
import { money } from "./domain";
import { remaining } from "./order-management";
import type { MailContent, MailKind } from "./mail-types";

export const ranzenLogoCid = "ranzen-logo@bss-vogtland.de";
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]!);

export function renderRanzenMail(order: StoredOrder, kind: MailKind, sender: string, acceptanceTest = false): MailContent {
  const seller = SELLER_DETAILS;
  const title = kind === "confirmation" ? "Deine Bestellbestätigung" : "Deine Ranzenbestellung liegt bereit";
  const subject = `${acceptanceTest ? "[RANZENMESSE TEST] " : ""}${title} · ${order.number}`;
  const blocks: string[] = [`Hallo ${order.customer.name},`];
  const items = (select: (line: StoredOrder["lines"][number]) => number) => order.lines.flatMap(line => {
    const count = select(line);
    return count > 0 ? [`${count} × ${line.snapshot.name}${line.snapshot.design ? ` · ${line.snapshot.design}` : ""}`] : [];
  });

  if (kind === "confirmation") {
    blocks.push(`vielen Dank für deine Bestellung auf der Ranzenmesse. Wir haben die vollständige Zahlung über ${money(order.totalCents)} für den Auftrag ${order.number} erfasst.`);
    blocks.push(["Deine Bestellung", ...order.lines.map(line => {
      const details = [line.snapshot.model, line.snapshot.design].filter(Boolean).join(" · ");
      const includes = line.snapshot.kind === "set" && line.snapshot.contents.length
        ? `\nIm Set enthalten: ${line.snapshot.contents.join(", ")}` : "";
      return `${line.quantity} × ${line.snapshot.name}${details ? ` · ${details}` : ""}\n${money(line.snapshot.priceCents)} je Stück · ${money(line.snapshot.priceCents * line.quantity)}${includes}`;
    }), `Gesamtbetrag: ${money(order.totalCents)}`].join("\n\n"));
    const issued = items(line => line.issuedImmediate + line.issuedPickup);
    blocks.push(issued.length ? ["Bereits ausgegeben", ...issued].join("\n") : "Für diesen Auftrag ist bisher keine Ausgabe erfasst.");
    const pickup = items(line => remaining(line).pendingPickup);
    if (pickup.length) blocks.push(["Noch zur Abholung vorgesehen", ...pickup].join("\n"));
  } else {
    blocks.push(`die noch offenen Abholartikel aus deinem Auftrag ${order.number} liegen für dich bereit.`);
    blocks.push(["Jetzt abholbereit", ...items(line => remaining(line).pendingPickup)].join("\n"));
    blocks.push(`Abholung bei ${seller.legalName}\n${seller.street}\n${seller.postalCode} ${seller.city}`);
  }

  blocks.push(`Hast du Fragen? Schreib uns an ${seller.email} oder ruf uns unter ${seller.phone} an.`,
    `Viele Grüße\nDein Team von ${seller.legalName}`);
  if (acceptanceTest) blocks.unshift("Funktionstest der Ranzenmesse. Dieser Auftrag und alle Buchungen sind synthetische Testdaten.");
  const text = [subject, ...blocks].join("\n\n");
  const paragraphs = blocks.map(block => `<p style="margin:0 0 16px">${escape(block).replaceAll("\n", "<br>")}</p>`).join("");
  const html = `<!doctype html><html lang="de"><meta charset="utf-8"><title>${escape(subject)}</title>
<body style="margin:0;padding:24px;background:#f6f2ec;color:#173047;font:16px/1.5 Arial,sans-serif">
<main style="max-width:580px;margin:auto;padding:24px;background:#fff;border-radius:12px">
<img src="cid:${ranzenLogoCid}" alt="${escape(seller.legalName)}" width="140" height="140" style="display:block;margin:-28px 0">
<h1 style="font-size:26px;margin:12px 0 18px">${escape(subject)}</h1>
${paragraphs}</main></body></html>`;
  return { subject, text, html, sender };
}
