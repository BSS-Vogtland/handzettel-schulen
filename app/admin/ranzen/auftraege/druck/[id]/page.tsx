import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { SELLER_DETAILS } from "@/app/lib/sellerSettings";
import PrintButton from "@/components/ranzen/PrintButton";
import type { StoredOrder } from "@/lib/ranzen/checkout-domain";
import { money } from "@/lib/ranzen/domain";
import { authorizeRanzen } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import styles from "./print.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Bestellschein Ranzenmesse",
  robots: { index: false, follow: false },
};

const date = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

export default async function RanzenPrintPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nachdruck?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const reprint = query.nachdruck === "1";
  const path = `/admin/ranzen/auftraege/druck/${encodeURIComponent(id)}${reprint ? "?nachdruck=1" : ""}`;
  try { await authorizeRanzen(); } catch { redirect(`/admin/login?next=${encodeURIComponent(path)}`); }
  if (!z.uuid().safeParse(id).success) notFound();

  const store = await repository();
  const order = await store.orderRpc("ranzen_order_lookup", { p_id: id }) as StoredOrder | null;
  if (!order || order.id !== id.toLowerCase()) notFound();

  const seller = SELLER_DETAILS;
  const positions = new Map(order.lines.map((line, index) => [line.lineId, index + 1]));
  return (
    <main className={styles.sheet}>
      <nav className={styles.controls} aria-label="Druckansicht">
        <Link href={`/admin/ranzen/auftraege?id=${order.id}`}>Zum Auftrag</Link>
        <PrintButton />
      </nav>
      <header className={styles.header}>
        <div className={styles.logo}>
          <Image src="/handzettel-logo.png" alt="BSS" width={144} height={144} unoptimized />
        </div>
        <address>
          <strong>{seller.legalName}</strong><br />
          {seller.street} · {seller.postalCode} {seller.city}<br />
          {seller.phone} · {seller.email}<br />
          {seller.website}
        </address>
      </header>
      <h1>Bestellschein Ranzenmesse</h1>
      {reprint && <p className={styles.reprint}>Nachdruck</p>}
      <p className={styles.number}>{order.number}</p>
      <div className={styles.details}>
        <p>Auftragsdatum <time dateTime={order.createdAt}>{date.format(new Date(order.createdAt))}</time></p>
        <p><strong>{order.customer.name}</strong><br />{order.customer.email}{order.customer.phone && <><br />{order.customer.phone}</>}</p>
      </div>

      <table className={styles.positions}>
        <thead>
          <tr><th colSpan={5} className={styles.tableTitle}>Positionen zum Auftrag {order.number}</th></tr>
          <tr>
            <th scope="col">Pos.</th><th scope="col">Artikel und Übergabe</th><th scope="col">Menge</th>
            <th scope="col">Einzelpreis</th><th scope="col">Summe</th>
          </tr>
        </thead>
        {order.lines.map((line, index) => (
          <tbody key={line.lineId}>
            <tr className={styles.item}>
              <th scope="row">{index + 1}</th>
              <td>
                <strong>{line.snapshot.name}</strong>
                <p>{line.snapshot.kind === "set" ? "Ranzenset" : `Zubehör zu Pos. ${positions.get(line.parentLineId ?? "") ?? "–"}`}</p>
                {line.snapshot.model && <p>Modell {line.snapshot.model}</p>}
                {line.snapshot.design && <p>Motiv {line.snapshot.design}</p>}
                <p>Zur Mitnahme auf der Messe vorgesehen: {line.immediate}</p>
                <p>Zur späteren Abholung im Laden vorgesehen: {line.pickup}</p>
                <p>Ausgabe bestätigt: {line.issuedImmediate + line.issuedPickup} von {line.quantity}</p>
              </td>
              <td>{line.quantity}</td>
              <td>{money(line.snapshot.priceCents)}</td>
              <td>{money(line.quantity * line.snapshot.priceCents)}</td>
            </tr>
            {line.snapshot.description && (
              <tr className={styles.content}><td>{index + 1}</td><td colSpan={4}>{line.snapshot.description}</td></tr>
            )}
            {line.snapshot.kind === "set" && line.snapshot.contents.map((content, contentIndex) => (
              <tr className={styles.content} key={contentIndex}>
                <td>{index + 1}</td>
                <td colSpan={4}>Im Set enthalten · {content}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      <section className={styles.summary} aria-label="Gesamtbetrag und Kassenvermerk">
        <p className={styles.total}><span>Gesamtbetrag</span> <strong>{money(order.totalCents)}</strong></p>
        <p className={styles.payment}>{order.paidAt ? `Zahlung bestätigt am ${date.format(new Date(order.paidAt))}.` : "Zahlung an der Messekasse noch offen."}</p>
        <p className={styles.cash}>Bezahlt am: __________ &nbsp;&nbsp; Kürzel: __________</p>
      </section>
    </main>
  );
}
