"use client";

import { useRef, useState, type FormEvent } from "react";
import type { StoredOrder } from "@/lib/ranzen/checkout-domain";
import { money } from "@/lib/ranzen/domain";
import { operationLabels, remaining, type ManagementRequest, type OrderHistory, type OrderOperation } from "@/lib/ranzen/order-management";
import { postJson, ranzenApi } from "./client-api";
import styles from "./ranzen.module.css";

const quantityModes = {
  issue: { label: "Warenausgabe bestätigen", input: "Jetzt auf der Messe ausgegeben", max: "canIssue" },
  ready: { label: "Abholware bereitlegen", input: "Jetzt bereitgelegt", max: "missing" },
  pickup: { label: "Abholung bestätigen", input: "Jetzt im Laden ausgegeben", max: "ready" },
} as const;
type QuantityMode = keyof typeof quantityModes;
type Mode = OrderOperation["kind"];
type Detail = { order: StoredOrder; history: OrderHistory[] };

function History({ history, order }: { history: OrderHistory[]; order: StoredOrder }) {
  return <details>
    <summary>Erfassungshistorie ({history.length})</summary>
    <ol>
      {history.map(entry => {
        const beforePayment = entry.before.payment;
        const afterPayment = entry.after.payment;
        return <li key={entry.id}>
          <strong>{operationLabels[entry.action.kind]}</strong>
          <p>{new Date(entry.at).toLocaleString("de-DE")} · {entry.actor}</p>
          {"reason" in entry.action && <p>Grund: {entry.action.reason}</p>}
          {!beforePayment && afterPayment && <p>{money(afterPayment.cents)}{afterPayment.reference && ` · Kassenreferenz ${afterPayment.reference}`}</p>}
          {beforePayment && !afterPayment && <p>Aufgehobene Zahlungsbestätigung über {money(beforePayment.cents)}</p>}
          {order.lines.map(line => {
            const before = entry.before.quantities?.[line.lineId];
            const after = entry.after.quantities[line.lineId];
            const changes = [
              ["Messeausgabe", before?.issuedImmediate ?? 0, after.issuedImmediate],
              ["Bereitgelegt insgesamt", before?.readyPickup ?? 0, after.readyPickup],
              ["Abgeholt", before?.issuedPickup ?? 0, after.issuedPickup],
            ] as const;
            const changed = changes.filter(([, from, to]) => from !== to);
            return changed.length > 0 && <p key={line.lineId}>{line.snapshot.name} · {line.snapshot.design}: {changed.map(([label, from, to]) => `${label} ${from} → ${to}`).join(" · ")}</p>;
          })}
        </li>;
      })}
    </ol>
  </details>;
}

export default function OrderActions({ order, history, onUpdate }: Detail & { onUpdate: (detail: Detail) => void }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, setPending] = useState<ManagementRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const [lineId, setLineId] = useState(order.lines[0].lineId);
  const correctionLine = order.lines.find(line => line.lineId === lineId) ?? order.lines[0];

  async function send(body: ManagementRequest) {
    if (lock.current) return;
    lock.current = true;
    setPending(body);
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/ranzenmesse/orders", { ...postJson(body), method: "PATCH", cache: "no-store" });
      const result = await response.json() as Detail & { error?: string };
      if (response.ok) {
        onUpdate(result);
        setPending(null);
        setMode(null);
        setNotice("Aktion gespeichert.");
        return;
      }
      if (response.status === 401) {
        window.location.assign("/admin/login?next=" + encodeURIComponent(window.location.pathname + window.location.search));
        return;
      }
      if (response.status < 500) setPending(null);
      if (response.status === 409) {
        if (result.order) onUpdate({ order: result.order, history });
        setMode(null);
        try {
          onUpdate(await ranzenApi<Detail>(`/api/ranzenmesse/orders?id=${order.id}`));
        } catch {
          setError("Der Auftrag wurde inzwischen geändert. Zum Fortfahren bitte die Seite neu laden.");
          return;
        }
      }
      setError(result.error ?? "Die Aktion konnte nicht bestätigt werden.");
    } catch {
      setError("Die Speicherung konnte nicht bestätigt werden. Dieselbe Aktion erneut senden.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode || pending) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "");
    let operation: OrderOperation;
    switch (mode) {
      case "payment":
      case "completeImmediate":
        operation = { kind: mode, reference: value("reference") };
        break;
      case "correctPayment":
        operation = { kind: mode, reason: value("reason") };
        break;
      case "correctQuantities":
        operation = { kind: mode, reason: value("reason"), lineId: correctionLine.lineId,
          issuedImmediate: Number(value("issuedImmediate")), readyPickup: Number(value("readyPickup")), issuedPickup: Number(value("issuedPickup")) };
        break;
      default: {
        const selections = order.lines.map(line => ({ lineId: line.lineId, quantity: Number(value(line.lineId)) }))
          .filter(item => item.quantity > 0);
        if (!selections.length) { setError("Bitte mindestens eine Menge größer als null eingeben."); return; }
        operation = { kind: mode, selections };
      }
    }
    void send({ orderId: order.id, revision: order.revision, actionId: crypto.randomUUID(), operation });
  }

  function choose(next: Mode) {
    setError("");
    setNotice("");
    setMode(next);
  }

  const quantityMode = mode && mode in quantityModes ? quantityModes[mode as QuantityMode] : null;
  const eligible = (key: QuantityMode) => order.lines.some(line => remaining(line)[quantityModes[key].max] > 0);
  const quickAvailable = order.lines.every(line => line.readyPickup === 0) &&
    (!order.paidAt || order.lines.some(line => remaining(line).pending > 0));

  return <section aria-label="Auftrag bearbeiten">
    <h3>Auftrag bearbeiten</h3>
    <div className={styles.row}>
      <button type="button" disabled={!!pending || !!order.paidAt} onClick={() => choose("payment")}>Zahlung bestätigen</button>
      {(Object.keys(quantityModes) as QuantityMode[]).map(key =>
        <button key={key} type="button" disabled={!!pending || !eligible(key)} onClick={() => choose(key)}>{quantityModes[key].label}</button>)}
      <button type="button" disabled={!!pending || !quickAvailable} onClick={() => choose("completeImmediate")}>Bezahlt und vollständig ausgehändigt</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {pending && !busy && <button type="button" onClick={() => void send(pending)}>Dieselbe Aktion erneut senden</button>}
    {mode && <form className={styles.panel} key={mode} onSubmit={submit}>
      <h3>{quantityMode?.label ?? (mode === "payment" ? "Zahlung bestätigen" : operationLabels[mode])}</h3>
      <p><strong>{order.number} · {order.customer.name} · {money(order.totalCents)}</strong></p>
      <fieldset disabled={!!pending}>
        {mode === "completeImmediate" && <p>Bestätigen, dass der volle Betrag bezahlt wurde und sämtliche Artikel auf der Messe übergeben wurden.</p>}
        {(mode === "payment" || mode === "completeImmediate" && !order.paidAt) &&
          <label>Bonnummer oder Kassenreferenz (optional)<input name="reference" maxLength={100} /></label>}
        {quantityMode && order.lines.map(line => {
          const limit = remaining(line)[quantityMode.max];
          return limit > 0 && <label key={line.lineId}>{quantityMode.input} · {line.snapshot.name} · {line.snapshot.design}
            <input name={line.lineId} type="number" min={0} max={limit} defaultValue={0} required />
            Bis zu {limit} Stück
          </label>;
        })}
        {mode === "correctPayment" && <p>Die digitale Bestätigung wird aufgehoben. Eine Geldrückzahlung wird nicht ausgelöst.</p>}
        {mode === "correctQuantities" && <>
          <label>Position korrigieren<select value={correctionLine.lineId} onChange={event => setLineId(event.target.value)}>
            {order.lines.map((line, index) => <option key={line.lineId} value={line.lineId}>{index + 1}. {line.snapshot.name} · {line.snapshot.design}</option>)}
          </select></label>
          <div key={correctionLine.lineId}>
            <label>Messeausgabe insgesamt<input name="issuedImmediate" type="number" min={0} max={correctionLine.quantity} defaultValue={correctionLine.issuedImmediate} required /></label>
            <label>Bereitgelegt insgesamt (einschließlich abgeholt)<input name="readyPickup" type="number" min={0} max={correctionLine.pickup} defaultValue={correctionLine.readyPickup} required /></label>
            <label>Abgeholt insgesamt<input name="issuedPickup" type="number" min={0} max={correctionLine.pickup} defaultValue={correctionLine.issuedPickup} required /></label>
          </div>
        </>}
        {(mode === "correctPayment" || mode === "correctQuantities") &&
          <label>Grund der Korrektur<textarea name="reason" required maxLength={500} /></label>}
        <div className={styles.row}>
          <button type="submit">{busy ? "Wird gespeichert …" : "Aktion verbindlich speichern"}</button>
          <button type="button" onClick={() => setMode(null)}>Abbrechen</button>
        </div>
      </fieldset>
    </form>}
    <details>
      <summary>Erfassung korrigieren</summary>
      <div className={styles.row}>
        <button type="button" disabled={!order.paidAt || !!pending} onClick={() => choose("correctPayment")}>Zahlungserfassung korrigieren</button>
        <button type="button" disabled={!!pending} onClick={() => choose("correctQuantities")}>Mengenerfassung korrigieren</button>
      </div>
    </details>
    <History history={history} order={order} />
  </section>;
}
