"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { StoredOrder } from "@/lib/ranzen/checkout-domain";
import { money } from "@/lib/ranzen/domain";
import { orderFilters, orderProgress, remaining, type OrderHistory } from "@/lib/ranzen/order-management";
import OrderActions from "./OrderActions";
import OrderMail from "./OrderMail";
import { ranzenApi } from "./client-api";
import styles from "./ranzen.module.css";

export default function RanzenOrders({ orderId }: { orderId?: string }) {
  const [orders, setOrders] = useState<StoredOrder[]>([]);
  const [history, setHistory] = useState<OrderHistory[]>([]);
  const [search, setSearch] = useState({ query: "" });
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const query = orderId ? "?id=" + encodeURIComponent(orderId) : search.query;
    let active = true;
    void ranzenApi<{ orders?: StoredOrder[]; order?: StoredOrder; history?: OrderHistory[] }>("/api/ranzenmesse/orders" + query)
      .then(result => {
        if (!active) return;
        setOrders(result.order ? [result.order] : result.orders ?? []);
        setHistory(result.history ?? []);
        setLoaded(true);
      }).catch(issue => {
        if (!active) return;
        setError(issue.message);
        setLoaded(true);
      });
    return () => { active = false; };
  }, [orderId, search]);

  function searchOrders(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = "?" + new URLSearchParams({ q: String(form.get("q") ?? ""), filter: String(form.get("filter") ?? "all") });
    setError("");
    setLoaded(false);
    setSearch({ query });
  }

  return <div className={styles.container}>
    <h1 className={styles.title}>Gespeicherte Ranzenaufträge</h1>
    <div className={styles.row}>
      <Link className={styles.touchLink} href="/ranzenmesse">Zur Auswahl</Link>
      <Link className={styles.touchLink} href="/admin/ranzen/auftraege">Alle Aufträge</Link>
    </div>
    {!orderId && <form className={styles.panel} onSubmit={searchOrders}>
      <label>Auftragsnummer oder Kundenname<input name="q" type="search" maxLength={160} /></label>
      <label>Statusfilter<select name="filter">
        {Object.entries(orderFilters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <button type="submit">Aufträge suchen</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!loaded && <p role="status">Aufträge werden geladen …</p>}
    {loaded && !error && !orders.length && <p>Keine passenden Ranzenaufträge gefunden.</p>}
    {loaded && !error && orders.map(order => {
      const progress = orderProgress(order.lines);
      const anyIssued = order.lines.some(line => line.issuedImmediate + line.issuedPickup > 0);
      return <article className={styles.panel} key={order.id}>
        <h2><Link href={`/admin/ranzen/auftraege?id=${order.id}`}>{order.number}</Link></h2>
        <p>{new Date(order.createdAt).toLocaleString("de-DE")} · {order.createdBy}</p>
        <h3>{order.customer.name}</h3>
        <p>{order.customer.email}{order.customer.phone && ` · ${order.customer.phone}`}</p>
        {order.customer.note && <p>{order.customer.note}</p>}
        <strong>Gesamt {money(order.totalCents)}</strong>
        <p><strong>{order.paidAt ? "Zahlung bestätigt" : "Zahlungsabgleich offen"}</strong>
          {order.payment && ` · ${money(order.payment.cents)} · ${new Date(order.payment.at).toLocaleString("de-DE")} · ${order.payment.actor}`}
          {order.payment?.reference && ` · Kassenreferenz ${order.payment.reference}`}</p>
        <p><strong>{progress.complete ? "Vollständig ausgegeben" : anyIssued ? "Ware ausgegeben · weitere Ware ausstehend" : "Ware ausstehend"}</strong></p>
        {anyIssued && !order.paidAt && <p>Ware ausgegeben · Zahlungsabgleich offen</p>}
        {progress.pickupReady && <p><strong>Abholbereit</strong></p>}
        {orderId && <>
          {order.lines.map((line, index) => {
            const left = remaining(line);
            return <div className={styles.panel} key={line.lineId}>
              <h3>{index + 1}. {line.snapshot.name} · {line.snapshot.model} · {line.snapshot.design}</h3>
              {line.snapshot.contents.length > 0 && <p>Im Set enthalten: {line.snapshot.contents.join(", ")}</p>}
              <p>{line.quantity} bestellt × {money(line.snapshot.priceCents)} · geplant Messe {line.immediate}, Abholung {line.pickup}</p>
              <p>Messeausgabe: {line.issuedImmediate} · Abgeholt: {line.issuedPickup} · Ausstehend: {left.pending}</p>
              {left.pendingPickup > 0 && <p>Abholware fehlt: {left.missing} · Liegt bereit: {left.ready}</p>}
            </div>;
          })}
          <div className={styles.row}>
            <Link prefetch={false} className={styles.touchLink} href={`/admin/ranzen/auftraege/druck/${order.id}`}>Bestellschein drucken</Link>
            <Link prefetch={false} className={styles.touchLink} href={`/admin/ranzen/auftraege/druck/${order.id}?nachdruck=1`}>Nachdruck</Link>
          </div>
          <OrderActions order={order} history={history} onUpdate={detail => {
            setOrders([detail.order]);
            setHistory(detail.history);
          }} />
          <OrderMail order={order} />
        </>}
      </article>;
    })}
  </div>;
}
