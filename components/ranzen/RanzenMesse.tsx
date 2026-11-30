"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { compatible, emptyCatalog, money, productLabel, snapshotProduct, totalCents, type CatalogRecord, type Draft, type DraftLine, type RanzenProduct } from "@/lib/ranzen/domain";
import { freshDraft, getRanzenWorkspace, readRanzenCart, writeRanzenCart } from "@/lib/ranzen/cart";
import { postJson, ranzenApi } from "./client-api";
import ProductImage from "./ProductImage";
import styles from "./ranzen.module.css";

export default function RanzenMesse() {
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [record, setRecord] = useState<CatalogRecord>({ revision: 0, data: emptyCatalog(), updated_at: "" });
  const [draft, setDraft] = useState<Draft | null>(null), [workspace, setWorkspace] = useState("");
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [warnings, setWarnings] = useState<string[]>([]);
  const [brand, setBrand] = useState(""), [model, setModel] = useState(""), [query, setQuery] = useState(""), [selectedId, setSelectedId] = useState("");
  const [savedDrafts, setSavedDrafts] = useState<Draft[]>([]), [showDrafts, setShowDrafts] = useState(false);
  const catalog = record.data;
  useEffect(() => {
    let live = true;
    async function load() {
      const scope = getRanzenWorkspace(localStorage), cache = readRanzenCart(localStorage, scope);
      const fresh = await ranzenApi<CatalogRecord>("/api/ranzenmesse/catalog");
      let initial = cache?.draft || freshDraft(), initialWarnings: string[] = [];
      if (cache && cache.draft.revision > 0) {
        const remote = await ranzenApi<{ draft: Draft; warnings: string[] }>("/api/ranzenmesse/drafts?id=" + cache.draft.id, { headers: { "X-Ranzen-Workspace": scope } });
        if (!cache.dirty) initial = remote.draft;
        if (cache.dirty && cache.draft.revision !== remote.draft.revision)
          initialWarnings.push("Dieser Entwurf wurde in einem anderen Fenster geändert. Deine lokale Auswahl bleibt erhalten; vor dem Speichern den zentralen Stand prüfen.");
        initialWarnings = [...initialWarnings, ...remote.warnings];
      }
      if (!live) return;
      setWorkspace(scope); setRecord(fresh); setDraft(initial); setDirty(cache?.dirty || false); setWarnings(initialWarnings); setLoaded(true);
      setSelectedId(initial.lines.find(l => l.snapshot.kind === "set")?.productId || "");
    }
    void load().catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [loadAttempt]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Aktion fehlgeschlagen."); } finally { setBusy(false); }
  }
  function commit(next: Draft, changed = true) {
    const updated = { ...next, totalCents: totalCents(next.lines) };
    setDraft(updated); setDirty(changed); setMessage("");
    try { writeRanzenCart(localStorage, workspace, updated, changed); }
    catch { setError("Die lokale Wiederherstellung konnte nicht gespeichert werden. Bitte den Entwurf zentral speichern und diese Seite bis dahin geöffnet lassen."); }
  }
  function addSet(product: RanzenProduct) {
    if (!draft) return;
    const old = draft.lines.find(l => l.productId === product.id && !l.parentLineId);
    if (old && old.quantity >= 99) { setError("Höchstens 99 Stück pro Position."); return; }
    if (draft.lines.length >= 100 && !old) { setError("Höchstens 100 Positionen je Entwurf."); return; }
    const lines = old ? draft.lines.map(l => l.lineId === old.lineId ? { ...l, quantity: l.quantity + 1 } : l)
      : [...draft.lines, { lineId: crypto.randomUUID(), productId: product.id, parentLineId: null, quantity: 1, snapshot: snapshotProduct(product, catalog) }];
    commit({ ...draft, lines });
  }
  const selected = catalog.products.find(p => p.id === selectedId && p.kind === "set");
  const parent = draft?.lines.find(l => l.productId === selectedId && l.snapshot.kind === "set");
  function addAccessory(product: RanzenProduct) {
    if (!draft || !parent) return;
    const old = draft.lines.find(l => l.productId === product.id && l.parentLineId === parent.lineId);
    if (old && old.quantity >= 99) { setError("Höchstens 99 Stück pro Position."); return; }
    if (draft.lines.length >= 100 && !old) { setError("Höchstens 100 Positionen je Entwurf."); return; }
    const lines = old ? draft.lines.map(l => l.lineId === old.lineId ? { ...l, quantity: l.quantity + 1 } : l)
      : [...draft.lines, { lineId: crypto.randomUUID(), productId: product.id, parentLineId: parent.lineId, quantity: 1, snapshot: snapshotProduct(product, catalog) }];
    commit({ ...draft, lines });
  }
  function remove(line: DraftLine) {
    if (!draft) return;
    if (draft.lines.some(l => l.parentLineId === line.lineId) && !window.confirm("Set und das dazu ausgewählte Zubehör aus diesem Entwurf entfernen?")) return;
    commit({ ...draft, lines: draft.lines.filter(l => l.lineId !== line.lineId && l.parentLineId !== line.lineId) });
  }
  function quantity(line: DraftLine, delta: number) {
    if (!draft) return;
    if (line.quantity + delta < 1) { remove(line); return; }
    if (line.quantity + delta > 99) return;
    commit({ ...draft, lines: draft.lines.map(l => l.lineId === line.lineId ? { ...l, quantity: l.quantity + delta } : l) });
  }
  async function save() {
    if (!draft) return;
    const body = { id: draft.id, revision: draft.revision, title: draft.title,
      lines: draft.lines.map(l => ({ lineId: l.lineId, productId: l.productId, quantity: l.quantity, parentLineId: l.parentLineId })) };
    const result = await ranzenApi<{ draft: Draft; warnings: string[] }>("/api/ranzenmesse/drafts", {
      ...postJson(body), headers: { "Content-Type": "application/json", "X-Ranzen-Workspace": workspace },
    });
    commit(result.draft, false); setWarnings(result.warnings);
    setMessage("Entwurf zentral gespeichert. Neue Positionen wurden mit dem aktuellen Katalog geprüft. Es wurde keine Bestellung ausgelöst.");
  }
  async function openSaved(saved: Draft) {
    if (dirty && !window.confirm("Die aktuell ungespeicherten Änderungen verwerfen und den gespeicherten Entwurf öffnen?")) return;
    const result = await ranzenApi<{ draft: Draft; warnings: string[] }>("/api/ranzenmesse/drafts?id=" + saved.id, { headers: { "X-Ranzen-Workspace": workspace } });
    commit(result.draft, false); setWarnings(result.warnings); setSelectedId(result.draft.lines.find(l => l.snapshot.kind === "set")?.productId || "");
    setMessage("Gespeicherten Entwurf geöffnet.");
  }
  const sets = catalog.products.filter(p => p.kind === "set" && (!brand || p.brandId === brand) && (!model || p.modelId === model)
    && productLabel(p, catalog).toLocaleLowerCase("de-DE").includes(query.toLocaleLowerCase("de-DE")));
  const accessories = selected ? catalog.products.filter(p => compatible(p, selected)) : [];
  return <div className={styles.container}>
    <p><a className={styles.touchLink} href="/ranzenmesse/abschluss">Kundenauftrag abschließen</a> · <a className={styles.touchLink} href="/admin/ranzen/auftraege">Gespeicherte Aufträge</a></p><h1 className={styles.title}>Ranzenset auswählen</h1>
    <p className={styles.lead}>Modell und Design wählen, den tatsächlichen Setinhalt ansehen und passendes Zubehör ergänzen. Auswahl als Entwurf speichern oder bewusst mit Kundendaten als Auftrag abschließen. Keine Onlinezahlung und keine automatische Rechnung.</p>
    {error && <div role="alert" className={styles.error}>{error}</div>}
    {message && <div role="status" className={styles.message}>{message}</div>}
    {warnings.map(w => <div className={styles.warning} key={w}>{w}</div>)}
    {!loaded && !error && <p>Ranzensortiment und Entwurf werden geladen …</p>}
    <div className={styles.row}><button disabled={busy} onClick={() => void run(async () => { if (!loaded) { setLoadAttempt(attempt => attempt + 1); return; } setRecord(await ranzenApi<CatalogRecord>("/api/ranzenmesse/catalog")); setMessage("Aktueller Katalog geladen. Gespeicherte Entwurfspositionen behalten ihren damaligen Stand."); })}>Katalog aktualisieren</button>
      <button disabled={busy || !loaded} onClick={() => {
        if (dirty && !window.confirm("Ungespeicherte Änderungen verwerfen und einen neuen Vorgang beginnen?")) return;
        commit(freshDraft()); setWarnings([]); setSelectedId("");
      }}>Neuer Vorgang</button>
      <button disabled={busy || !loaded} onClick={() => void run(async () => {
        const result = await ranzenApi<{ drafts: Draft[] }>("/api/ranzenmesse/drafts", { headers: { "X-Ranzen-Workspace": workspace } });
        setSavedDrafts(result.drafts); setShowDrafts(true);
      })}>Gespeicherte Entwürfe öffnen</button></div>
    {showDrafts && <section className={styles.panel} style={{ marginTop: 16 }}><h2>Gespeicherte Entwürfe dieses Browsers</h2>
      <p className={styles.muted}>Jeder Vorgang hat einen eigenen Entwurf. Andere Tablets überschreiben diese Auswahl auch bei derselben Anmeldung nicht.</p>
      {!savedDrafts.length && <p>Noch kein Entwurf zentral gespeichert.</p>}
      <div className={styles.grid}>{savedDrafts.map(saved => <article key={saved.id} className={styles.card}>
        <h3>{saved.title}</h3><p>{new Date(saved.updatedAt).toLocaleString("de-DE")} · {saved.lines.length} Positionen</p><strong>{money(saved.totalCents)}</strong>
        <button disabled={busy} onClick={() => void run(() => openSaved(saved))}>Entwurf öffnen</button></article>)}</div>
      <button onClick={() => setShowDrafts(false)}>Entwurfsliste schließen</button></section>}
    {loaded && <div className={styles.layout} style={{ marginTop: 20 }}>
      <div>
        <div className={styles.toolbar}><label>Suche nach Modell oder Design<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Designname eingeben"/></label>
          <label>Marke<select value={brand} onChange={e => { setBrand(e.target.value); setModel(""); }}><option value="">Alle Marken</option>{catalog.brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Modell<select value={model} onChange={e => setModel(e.target.value)}><option value="">Alle Modelle</option>{catalog.models.filter(m => !brand || m.brandId === brand).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label></div>
        {!sets.length && <div className={styles.empty}><h2>Noch kein passendes freigegebenes Ranzenset</h2>
          <p>Filter zurücksetzen oder in der Verwaltung Marke, Modell und Design prüfen. Für die Auswahl müssen aktuelle Artikelnummer, Verkaufspreis, Lieferbarkeit und Setinhalt freigegeben sein.</p>
          <Link className={styles.link} href="/admin/ranzen">Zur Ranzenverwaltung</Link></div>}
        <div className={styles.grid}>{sets.map(p => <article key={p.id} className={styles.card + " " + (p.id === selectedId ? styles.highlight : "")}>
          <ProductImage url={p.imageUrl} label={productLabel(p, catalog)}/><p>{catalog.brands.find(b => b.id === p.brandId)?.name} · {catalog.models.find(m => m.id === p.modelId)?.name}</p>
          <h2>{p.design}</h2><p>{p.name}</p><strong className={styles.price}>{money(p.priceCents!)} <small>Setpreis</small></strong>
          <button aria-pressed={p.id === selectedId} className={p.id === selectedId ? styles.selected : ""} onClick={() => setSelectedId(p.id)}>Design wählen: {p.design}</button>
        </article>)}</div>
        {selected && <section className={styles.panel} style={{ marginTop: 24 }} aria-label="Gewähltes Ranzenset">
          <div className={styles.detail}><ProductImage url={selected.imageUrl} label={productLabel(selected, catalog)}/><div>
            <h2>{productLabel(selected, catalog)}</h2><p>{selected.description}</p><h3 style={{ marginTop: 16 }}>Im Setpreis enthalten</h3>
            <ul className={styles.contents}>{selected.contents.map((part, i) => <li key={i}>{part}</li>)}</ul>
            <p className={styles.muted}>Diese Bestandteile werden nicht zusätzlich berechnet.</p><p className={styles.price}>{money(selected.priceCents!)} Gesamtpreis je Set</p>
          </div></div>
          <button disabled={busy} className={styles.primary} onClick={() => addSet(selected)}>Set in den Warenkorb</button>
          <h3>Zusätzlich passendes Zubehör · eigener Preis</h3>
          <p className={styles.muted}>Nur ausdrücklich zugeordnete Artikel werden angeboten. Bereits enthaltene Bestandteile stehen oben; zusätzlich ausgewählte Patches werden separat berechnet.</p>
          {!parent && <div className={styles.warning}>Zuerst dieses Ranzenset in den Warenkorb legen, dann Zubehör ergänzen.</div>}
          {!accessories.length && <p>Für dieses Design ist noch kein zusätzliches Zubehör freigegeben.</p>}
          <div className={styles.grid}>{accessories.map(a => <article key={a.id} className={styles.card}>
            <ProductImage url={a.imageUrl} label={productLabel(a, catalog)}/><h3>{a.name}</h3><p>{a.design}</p><strong className={styles.price}>+ {money(a.priceCents!)}</strong>
            <button disabled={busy || !parent} onClick={() => addAccessory(a)}>Zubehör hinzufügen: {a.name}</button>
          </article>)}</div>
        </section>}
      </div>
      {draft && <aside className={styles.panel + " " + styles.cart} aria-label="Ranzen-Warenkorb">
        <h2>Deine Auswahl</h2><span className={styles.badge}>{dirty || !draft.revision ? "Noch nicht zentral gespeichert" : "Entwurf zentral gespeichert"}</span>
        <label>Interne Entwurfsbezeichnung<input maxLength={100} value={draft.title} onChange={e => commit({ ...draft, title: e.target.value })} placeholder="Keine Kundendaten eingeben"/></label>
        <p className={styles.muted}>Für diese Etappe bitte keine Kundendaten eintragen.</p>
        {!draft.lines.length && <p>Der Warenkorb ist noch leer. Wähle zuerst ein Ranzenset.</p>}
        {draft.lines.map(line => <div key={line.lineId} className={styles.cartLine}>
          <span className={styles.badge}>{line.snapshot.kind === "set" ? "Ranzenset" : "Zusätzliches Zubehör"}</span>
          <strong>{line.snapshot.name} · {line.snapshot.design}</strong>
          <p className={styles.muted}>{money(line.snapshot.priceCents)} je Stück · {line.snapshot.sku}</p>
          {line.snapshot.kind === "set" && <details><summary>Setinhalt anzeigen</summary><ul className={styles.contents}>{line.snapshot.contents.map((part, i) => <li key={i}>{part}</li>)}</ul></details>}
          {line.parentLineId && <p className={styles.muted}>Zu {draft.lines.find(l => l.lineId === line.parentLineId)?.snapshot.design || "gewähltem Set"}</p>}
          <div className={styles.quantity}><button disabled={busy} aria-label="Menge verringern" onClick={() => quantity(line, -1)}>−</button><output aria-label="Menge">{line.quantity}</output><button disabled={busy || line.quantity >= 99} aria-label="Menge erhöhen" onClick={() => quantity(line, 1)}>+</button></div>
          <strong>{money(line.quantity * line.snapshot.priceCents)}</strong>
          <button disabled={busy} onClick={() => remove(line)}>Position entfernen</button>
        </div>)}
        <div className={styles.total}><span>Gesamtsumme</span><output data-testid="ranzen-total">{money(totalCents(draft.lines))}</output></div>
        <button className={styles.primary} disabled={busy || !draft.title.trim()} onClick={() => void run(save)}>Entwurf speichern</button>
        {!!draft.updatedAt && <p className={styles.muted}>Zuletzt zentral gespeichert: {new Date(draft.updatedAt).toLocaleString("de-DE")}</p>}
        <p className={styles.muted}>Nur ein Entwurf. Kein Auftrag, kein Zahlungsbeleg und keine Versandzusage. Der Schulbedarf-Warenkorb bleibt getrennt.</p>
      </aside>}
    </div>}
  </div>;
}
