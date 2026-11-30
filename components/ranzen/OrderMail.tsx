"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { StoredOrder } from "@/lib/ranzen/checkout-domain";
import { ranzenLogoCid } from "@/lib/ranzen/mail-message";
import { mailLabels, mailStatuses, type MailKind, type MailMode, type MailView } from "@/lib/ranzen/mail-types";
import { postJson, ranzenApi } from "./client-api";
import styles from "./ranzen.module.css";

const endpoint = "/api/ranzenmesse/orders/mail";
const date = (value: string) => new Date(value).toLocaleString("de-DE");
const commands = {
  retry: "Fehlgeschlagene Sendung wiederholen",
  resolveHanded: "Annahme nach Prüfung dokumentieren",
  resolveFailed: "Ablehnung nach Prüfung dokumentieren",
  resend: "Erneute Zusendung anlegen",
} as const;
const actionLabels: Record<string, string> = {
  attempt: "Versandversuch",
  retry: "Wiederholung angefordert",
  resolveHanded: "Annahme nach Prüfung dokumentiert",
  resolveFailed: "Ablehnung nach Prüfung dokumentiert",
  resend: "Erneute Zusendung angelegt",
  ...mailStatuses,
};
type Command = keyof typeof commands;
type Selection = { command: Command; message: MailView; actionId: string };
type Response = { messages: MailView[]; mode: MailMode; eligible: boolean };

export default function OrderMail({ order }: { order: StoredOrder }) {
  const [data, setData] = useState<Response>();
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState<Selection>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => {
      void ranzenApi<Response>(endpoint + "?id=" + order.id).then(result => {
        if (active) setData(result);
      }).catch(issue => {
        if (active) setError(issue.message);
      });
    };
    load();
    const timer = window.setInterval(load, 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [order.id, order.revision, refresh]);

  async function send(command: Command | "notify", kind: MailKind, eventId: string | null, reason = "", actionId = crypto.randomUUID()) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await ranzenApi(endpoint, postJson({ orderId: order.id, kind, command, eventId, reason, actionId }));
      setSelection(undefined);
      setNotice(command === "notify" && data?.mode === "preview" ? "Abholvorschau angelegt." : "Aktion gespeichert.");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Aktion konnte nicht bestätigt werden.");
    } finally {
      setRefresh(value => value + 1);
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    void send(selection.command, selection.message.kind, selection.message.id, reason, selection.actionId);
  }

  const choose = (command: Command, message: MailView) => {
    setSelection({ command, message, actionId: crypto.randomUUID() });
    setNotice("");
    setError("");
  };

  return <section className={styles.panel} aria-label="Kundennachrichten">
    <h3>Kundennachrichten</h3>
    <button type="button" disabled={busy} onClick={() => { setError(""); setRefresh(value => value + 1); }}>Versandstatus aktualisieren</button>
    {data?.mode === "preview" && <p>Vorschaumodus. Nachrichten werden hier gespeichert und können angesehen werden.</p>}
    {data?.mode === "test" && <p>Testadapter. Ergebnisse stammen aus einem isolierten Versandtest.</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Nachrichten werden geladen …</p>}
    {data && (Object.keys(mailLabels) as MailKind[]).map(kind => {
      const messages = data.messages.filter(message => message.kind === kind);
      const nowEligible = kind === "confirmation" ? !!order.paidAt : data.eligible;
      const active = messages.some(message => ["queued", "processing", "unknown"].includes(message.status));
      return <section key={kind} className={styles.panel} aria-label={mailLabels[kind]}>
        <h4>{mailLabels[kind]}</h4>
        {!messages.length && <p>{kind === "confirmation"
          ? order.paidAt ? "Für diesen Auftrag wurde noch keine Bestellbestätigung angelegt." : "Vorgesehen nach bestätigter Zahlung."
          : nowEligible ? "Die Abholware liegt bereit. Eine Nachricht wurde noch nicht angelegt." : "Vorgesehen nach Zahlungsabgleich und vollständiger Bereitstellung."}</p>}
        {kind === "pickup" && nowEligible && !messages.length &&
          <button type="button" disabled={busy} onClick={() => void send("notify", kind, null)}>Kunden benachrichtigen</button>}
        {messages.map(message => <div key={message.id} className={styles.panel}>
          <p><strong>{mailStatuses[message.status]}</strong>{!message.original && " · Erneute Zusendung"}</p>
          <p>Angelegt {date(message.created_at)} · {message.actor}</p>
          <p>Versandversuche {message.attempts}{message.last_attempt_at && ` · zuletzt ${date(message.last_attempt_at)}`}</p>
          {message.status === "handed" && <p>Die Zustellung beim Kunden ist damit noch nicht bestätigt.</p>}
          {message.last_error && <p>{message.last_error}</p>}
          <details>
            <summary>Vollständige Mailvorschau</summary>
            <p>Von {message.content.sender} · An {message.recipient}</p>
            <p><strong>{message.content.subject}</strong></p>
            <iframe className={styles.mailPreview} sandbox="" title={`HTML-Vorschau ${mailLabels[kind]}`}
              srcDoc={message.content.html.replace(`cid:${ranzenLogoCid}`, "/handzettel-logo.png")} />
            <details><summary>Textfassung</summary><pre className={styles.mailText}>{message.content.text}</pre></details>
          </details>
          {message.history.length > 0 && <details>
            <summary>Versandhistorie</summary>
            <ol>{message.history.map((entry, index) => <li key={index}>
              {date(entry.at)} · {actionLabels[entry.action] ?? entry.action}
              {entry.actor && ` · ${entry.actor}`}{entry.reason && ` · ${entry.reason}`}{entry.providerId && ` · Dienst-ID ${entry.providerId}`}
            </li>)}</ol>
          </details>}
          <div className={styles.row}>
            {message.status === "failed" && nowEligible && message.mode === data.mode &&
              <button disabled={busy} type="button" onClick={() => choose("retry", message)}>{commands.retry}</button>}
            {message.status === "unknown" && (["resolveHanded", "resolveFailed"] as const).map(command =>
              <button key={command} disabled={busy} type="button" onClick={() => choose(command, message)}>{commands[command]}</button>)}
            {["handed", "held"].includes(message.status) && nowEligible && !active && message.mode === data.mode &&
              <button disabled={busy} type="button" onClick={() => choose("resend", message)}>{commands.resend}</button>}
          </div>
          {selection?.message.id === message.id && <form key={selection.actionId} onSubmit={submit} className={styles.panel}>
            <p><strong>{commands[selection.command]}</strong></p>
            {selection.command.startsWith("resolve") && <p>Bitte erst den Versanddienst prüfen und das Ergebnis hier festhalten.</p>}
            <label>{selection.command === "retry" ? "Vermerk (optional)" : "Grund beziehungsweise Prüfergebnis"}
              <textarea required={selection.command !== "retry"} name="reason" maxLength={500} /></label>
            <button type="submit" disabled={busy}>Aktion verbindlich speichern</button>
            <button type="button" disabled={busy} onClick={() => setSelection(undefined)}>Abbrechen</button>
          </form>}
        </div>)}
      </section>;
    })}
  </section>;
}
