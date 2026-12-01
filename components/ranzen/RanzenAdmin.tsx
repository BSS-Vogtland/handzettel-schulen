"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { activationProblems, blankProduct, emptyCatalog, euroInput, money, parseEuro, productLabel, selectable, type Brand, type CatalogRecord, type RanzenProduct } from "@/lib/ranzen/domain";
import { ModelAdmin, ModelAssignments } from "./RanzenModelAdmin";
import ProductImage from "./ProductImage";
import { postJson, ranzenApi } from "./client-api";
import styles from "./ranzen.module.css";
type Report = { rows: number; added: number; skipped: number; excluded: number; warnings: string[] };
const starter: CatalogRecord = { revision: 0, data: emptyCatalog(), updated_at: "" };
export default function RanzenAdmin() {
  const [record, setRecord] = useState(starter), [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState("structure"), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [query, setQuery] = useState(""), [brandFilter, setBrandFilter] = useState(""), [statusFilter, setStatusFilter] = useState(""), [kindFilter, setKindFilter] = useState("");
  const [editor, setEditor] = useState<RanzenProduct | null>(null), [price, setPrice] = useState(""), [contents, setContents] = useState("");
  const [brand, setBrand] = useState<Brand>({ id: "", name: "", active: false });
  const [openedModel, setOpenedModel] = useState("");
  const [showBrands, setShowBrands] = useState(false);
  const [csv, setCsv] = useState(""), [fileName, setFileName] = useState(""), [bundled, setBundled] = useState(true), [preview, setPreview] = useState<{ report: Report; revision: number } | null>(null);
  const editorRef = useRef<HTMLElement>(null), c = record.data;
  const selectedModel = tab === "products" ? c.models.find(model => model.id === openedModel) : undefined;
  const modelDesigns = selectedModel ? c.products.filter(p => p.kind === "set" && p.modelId === selectedModel.id) : [];
  useEffect(() => {
    let active = true;
    ranzenApi<CatalogRecord>("/api/admin/ranzen/catalog").then(r => { if (active) { setRecord(r); setLoaded(true); } }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); return true; } catch (e) { setError(e instanceof Error ? e.message : "Aktion fehlgeschlagen."); return false; } finally { setBusy(false); }
  }
  function edit(p: RanzenProduct) {
    setEditor(structuredClone(p)); setPrice(euroInput(p.priceCents)); setContents(p.contents.join("\n")); setTab("products");
    requestAnimationFrame(() => editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  async function mutate(operation: unknown) {
    const next = await ranzenApi<CatalogRecord & { changedId: string }>("/api/admin/ranzen/catalog", postJson({ revision: record.revision, operation }));
    setRecord(next); setPreview(null); setMessage("Änderung gespeichert.");
    return next;
  }
  function openModel(id: string) {
    setOpenedModel(id); setEditor(null); setQuery(""); setStatusFilter(""); setTab("products");
  }
  function update(patch: Partial<RanzenProduct>) { if (editor) setEditor({ ...editor, ...patch }); }
  function toggleLink(field: "compatibleModelIds" | "compatibleVariantIds", id: string, checked: boolean) {
    if (editor) update({ [field]: checked ? [...editor[field], id] : editor[field].filter(v => v !== id) });
  }
  async function saveProduct(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    await run(async () => {
      const value = Object.fromEntries(Object.entries(editor).filter(([key]) => !["priceCents", "source"].includes(key)));
      const saved = await mutate({ kind: "product", value: { ...value, priceEuro: price, contents: contents.split(/\r?\n/).map(s => s.trim()).filter(Boolean) } });
      const product = saved.data.products.find(p => p.id === editor.id);
      if (product) edit(product);
    });
  }
  function newProduct(kind: "set" | "accessory") {
    if (!c.brands.length) { setTab("structure"); setMessage("Bitte zuerst eine Marke anlegen."); return; }
    if (selectedModel && kind === "set") {
      edit({ ...blankProduct(selectedModel.brandId), modelId: selectedModel.id, name: selectedModel.name, contents: [...(selectedModel.setTemplate ?? [])] });
    } else {
      edit(blankProduct(c.brands[0].id, kind));
    }
  }
  const filtered = (selectedModel ? modelDesigns : c.products).filter(p => (selectedModel || ((!brandFilter || p.brandId === brandFilter) && (!kindFilter || p.kind === kindFilter)))
    && (!statusFilter || (statusFilter === "active" ? selectable(p, c) : !selectable(p, c)))
    && [productLabel(p, c), p.sku, p.source?.originalNumber].join(" ").toLocaleLowerCase("de-DE").includes(query.toLocaleLowerCase("de-DE")));
  const saveModelChange = (operation: unknown) => run(async () => { await mutate(operation); });
  let editorProblems: string[] = [];
  if (editor) {
    try { editorProblems = activationProblems({ ...editor, priceCents: parseEuro(price), contents: contents.split(/\r?\n/).filter(s => s.trim()) }, c); }
    catch (e) { editorProblems = [e instanceof Error ? e.message : "Ungültiger Preis."]; }
  }
  async function importPreview() {
    const result = await ranzenApi<{ report: Report; revision: number }>("/api/admin/ranzen/import", postJson({ revision: record.revision, preview: true, ...(bundled ? { bundled: true } : { csv }) }));
    setPreview(result);
  }
  return <div className={styles.container}>
    <p><a className={styles.touchLink} href="/ranzenmesse/abschluss">Kundenauftrag abschließen</a> · <a className={styles.touchLink} href="/admin/ranzen/auftraege">Gespeicherte Aufträge</a></p><h1 className={styles.title}>Ranzensortiment verwalten</h1>
    <p className={styles.lead}>Marken, Modelle und einzelne Designs getrennt pflegen. Ein Set hat einen gemeinsamen Preis; kostenpflichtiges Zubehör wird ausdrücklich zugeordnet. Änderungen wirken nur im Ranzenbereich.</p>
    <div className={styles.row}><span className={styles.badge}>{c.products.length} Artikel</span><span className={styles.badge}>{c.products.filter(p => selectable(p, c)).length} auswählbar</span>
      <button disabled={busy} onClick={() => void run(async () => { const next = await ranzenApi<CatalogRecord>("/api/admin/ranzen/catalog"); setRecord(next); setLoaded(true); setPreview(null); setMessage("Katalog neu geladen. Offene Formulareingaben bleiben erhalten."); })}>Katalog neu laden</button></div>
    <div className={styles.tabs}>{[["structure", "Marken & Modelle"], ["products", "Artikel & Designs"], ["import", "Import"]].map(([key, label]) =>
      <button key={key} disabled={!loaded || busy} className={tab === key ? styles.selected : ""} aria-pressed={tab === key} onClick={() => { setTab(key); setOpenedModel(""); setEditor(null); }}>{label}</button>)}</div>
    {error && <div role="alert" className={styles.error}>{error}</div>}
    {message && <div role="status" className={styles.message}>{message}</div>}
    {!loaded && !error && <p>Lade Ranzensortiment …</p>}
    {loaded && selectedModel && <button type="button" onClick={() => { setTab("structure"); setOpenedModel(""); setEditor(null); }}>Zur Modellübersicht</button>}
    {loaded && (tab === "structure" || selectedModel) && <ModelAdmin catalog={c} selected={selectedModel} busy={busy} mutate={saveModelChange} onOpen={openModel} />}
    {loaded && tab === "products" && <>
      <div className={styles.row}><button className={styles.primary} disabled={busy} onClick={() => newProduct("set")}>{selectedModel ? "Neues Design" : "Neues Ranzenset / Design"}</button>
        {!selectedModel && <button disabled={busy} onClick={() => newProduct("accessory")}>Neues Zubehör</button>}</div>
      <div className={styles.toolbar}>
        <label>Artikel suchen<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Modell, Design oder Artikelnummer"/></label>
        {!selectedModel && <><label>Marke filtern<select value={brandFilter} onChange={e => setBrandFilter(e.target.value)}><option value="">Alle Marken</option>{c.brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Artikelart filtern<select value={kindFilter} onChange={e => setKindFilter(e.target.value)}><option value="">Sets & Zubehör</option><option value="set">Ranzensets</option><option value="accessory">Zubehör</option></select></label></>}
        <label>Status filtern<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">Alle</option><option value="active">Auswählbar</option><option value="draft">Entwurf / nicht auswählbar</option></select></label>
      </div>
      <div className={editor ? styles.adminGrid : ""}><div className={selectedModel ? styles.designList : styles.grid}>
        {!filtered.length && <div className={styles.empty}>{selectedModel ? "Keine passenden Designs in diesem Modell." : "Keine passenden Artikel."}</div>}
        {filtered.map(p => <article className={styles.card} key={p.id} data-product-id={p.id}>
          <ProductImage url={p.imageUrl} label={productLabel(p, c)}/>
          <span className={styles.badge + " " + (selectable(p, c) ? styles.active : "")}>{selectable(p, c) ? "Aktiv und auswählbar" : p.active ? "Aktiv · nicht auswählbar" : "Inaktiv"}</span>
          <h2>{p.name}</h2><p>{p.design || "Design noch offen"} · {c.brands.find(b => b.id === p.brandId)?.name}</p>
          <strong>{p.priceCents === null ? "Verkaufspreis offen" : money(p.priceCents)}</strong><small>{p.sku || "Artikelnummer noch offen"}</small>
          <button disabled={busy} onClick={() => edit(p)}>Bearbeiten</button>
          <button disabled={busy} onClick={() => void run(async () => { const next = await mutate({ kind: "duplicate", id: p.id }); edit(next.data.products.find(v => v.id === next.changedId)!); setMessage("Vorlage kopiert. Neue Artikelnummer vergeben und Angaben prüfen; die Kopie bleibt zunächst inaktiv."); })}>Als Vorlage duplizieren</button>
          <button disabled={busy} onClick={() => void run(async () => { await mutate({ kind: "active", entity: "product", id: p.id, active: !p.active }); if (editor?.id === p.id) update({ active: !p.active }); })}>{p.active ? "Design deaktivieren" : "Design aktivieren"}</button>
        </article>)}
      </div>
      {editor && <section ref={editorRef} className={styles.panel} aria-label="Artikel bearbeiten">
        <h2>{c.products.some(p => p.id === editor.id) ? "Artikel bearbeiten" : "Neuer Artikel"}</h2>
        <form onSubmit={saveProduct} className={styles.panel}>
          <label>Artikelart<select value={editor.kind} disabled={!!selectedModel || busy || c.products.some(p => p.id === editor.id)} onChange={e => update({ kind: e.target.value as "set" | "accessory" })}><option value="set">Vollständiges Ranzenset</option><option value="accessory">Kostenpflichtiges Zubehör</option></select></label>
          <label>Marke<select required disabled={!!selectedModel} value={editor.brandId} onChange={e => update({ brandId: e.target.value, modelId: null })}>{c.brands.map(b => <option key={b.id} value={b.id}>{b.name}{b.active ? "" : " (inaktiv)"}</option>)}</select></label>
          <label>Modell<select disabled={!!selectedModel} value={editor.modelId || ""} onChange={e => update({ modelId: e.target.value || null })}><option value="">Bitte wählen{editor.kind === "accessory" ? " / nicht modellgebunden" : ""}</option>{c.models.filter(m => m.brandId === editor.brandId).map(m => <option key={m.id} value={m.id}>{m.name}{m.active ? "" : " (inaktiv)"}</option>)}</select></label>
          <label>Artikelbezeichnung<input required maxLength={160} value={editor.name} onChange={e => update({ name: e.target.value })}/></label>
          <label>Design / Motiv<input maxLength={160} value={editor.design} onChange={e => update({ design: e.target.value })}/></label>
          <div className={styles.formGrid}><label>Artikelnummer / SKU<input maxLength={80} value={editor.sku} onChange={e => update({ sku: e.target.value })}/></label>
            <label>Verkaufspreis in Euro<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="z. B. 249,95"/></label></div>
          <label>Beschreibung<textarea value={editor.description} onChange={e => update({ description: e.target.value })}/></label>
          <label>Bild-URL (HTTPS oder hochgeladenes Bild)<input value={editor.imageUrl} onChange={e => update({ imageUrl: e.target.value })}/></label>
          <label>Produktbild hochladen<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (file) void run(async () => { const data = new FormData(); data.set("image", file); const result = await ranzenApi<{ url: string }>("/api/admin/ranzen/images", { method: "POST", body: data }); update({ imageUrl: result.url }); setMessage("Bild hochgeladen. Artikel anschließend speichern."); });
          }}/></label>
          {editor.kind === "set" && <><label>Enthaltene Setbestandteile – eine Zeile je Bestandteil<textarea value={contents} onChange={e => setContents(e.target.value)} placeholder="Tatsächlichen Lieferumfang eintragen; keine Bestandteile vermuten."/></label>
            <p className={styles.muted}>Alle hier genannten Bestandteile sind im Setpreis enthalten. Bereits enthaltene Patches hier aufführen; zusätzliche Patches separat als Zubehör anlegen.</p>
            <label className={styles.check}><input type="checkbox" checked={editor.contentsConfirmed} onChange={e => update({ contentsConfirmed: e.target.checked })}/>Tatsächlicher Setinhalt ist fachlich bestätigt</label></>}
          {editor.kind === "accessory" && <><h3>Ausdrücklich passendes Zubehör</h3><p className={styles.muted}>Nur bestätigte Zuordnungen auswählen. Gleicher Name oder gleiches Motiv genügt nicht.</p>
            <div className={styles.compat}>{c.models.map(m => <label className={styles.check} key={m.id}><input type="checkbox" checked={editor.compatibleModelIds.includes(m.id)} onChange={e => toggleLink("compatibleModelIds", m.id, e.target.checked)}/>Alle Designs von {c.brands.find(b => b.id === m.brandId)?.name} · {m.name}</label>)}</div>
            <details><summary>Alternativ: nur bestimmte Designs freigeben</summary><div className={styles.compat}>{c.products.filter(p => p.kind === "set").map(p => <label className={styles.check} key={p.id}><input type="checkbox" checked={editor.compatibleVariantIds.includes(p.id)} onChange={e => toggleLink("compatibleVariantIds", p.id, e.target.checked)}/>{productLabel(p, c)}</label>)}</div></details></>}
          {editor.source && <div className={styles.warning}><h3>Unveränderte Importquelle</h3><p>{editor.source.location} · Quellnummer: {editor.source.originalNumber || "offen"}</p>
            <p>Historischer Preis: {editor.source.historicalPriceCents === null ? "offen" : money(editor.source.historicalPriceCents)} – kein freigegebener Verkaufspreis</p>
            <p>{editor.source.originalDescription}</p><ul className={styles.contents}>{editor.source.findings.map((finding, i) => <li key={i}>{finding}</li>)}</ul>
            <label className={styles.check}><input type="checkbox" checked={editor.sourceReviewed} onChange={e => update({ sourceReviewed: e.target.checked })}/>Quellangaben und Variantenzuordnung fachlich geprüft</label>
            <label>Prüfvermerk / Klärung vorhandener Sperrfelder<textarea value={editor.reviewNote} onChange={e => update({ reviewNote: e.target.value })}/></label></div>}
          <label className={styles.check}><input type="checkbox" checked={editor.availabilityConfirmed} onChange={e => update({ availabilityConfirmed: e.target.checked })}/>Aktuelle Lieferbarkeit ist bestätigt</label>
          <label className={styles.check}><input type="checkbox" checked={editor.active} onChange={e => update({ active: e.target.checked })}/>Dieses Design / diesen Zubehörartikel aktivieren</label>
          <p className={styles.muted}>Zusätzlich müssen die Marke und gegebenenfalls das Modell aktiv sein. Deaktivierte Artikel bleiben in gespeicherten Entwürfen nachvollziehbar.</p>
          {editorProblems.length > 0 && <div className={styles.warning}><strong>Vor der Freigabe noch offen</strong><ul className={styles.contents}>{editorProblems.map(problem => <li key={problem}>{problem}</li>)}</ul></div>}
          <div className={styles.row}><button className={styles.primary} type="submit" disabled={busy}>Artikel speichern</button><button type="button" disabled={busy} onClick={() => setEditor(null)}>Editor schließen</button></div>
        </form>
      </section>}</div>
      {selectedModel && !editor && <ModelAssignments key={selectedModel.id + JSON.stringify(selectedModel.setTemplate ?? [])}
        catalog={c} model={selectedModel} designs={modelDesigns} busy={busy} mutate={saveModelChange} />}
    </>}
    {loaded && tab === "structure" && <>
      <button type="button" onClick={() => setShowBrands(!showBrands)}>{showBrands ? "Markenverwaltung schließen" : "Marken verwalten"}</button>
      {showBrands &&
      <section className={styles.panel}><h2>Marken</h2><form className={styles.panel} onSubmit={e => { e.preventDefault(); void run(async () => { await mutate({ kind: "brand", value: { ...brand, id: brand.id || crypto.randomUUID() } }); setBrand({ id: "", name: "", active: false }); }); }}>
        <label>Markenname<input required value={brand.name} onChange={e => setBrand({ ...brand, name: e.target.value })}/></label>
        <label className={styles.check}><input type="checkbox" checked={brand.active} onChange={e => setBrand({ ...brand, active: e.target.checked })}/>Marke aktiv</label>
        <button className={styles.primary} disabled={busy}>Marke speichern</button>
        {brand.id && <button type="button" onClick={() => setBrand({ id: "", name: "", active: false })}>Neue Marke statt bearbeiten</button>}
      </form><ul className={styles.list}>{c.brands.map(b => <li key={b.id}><strong>{b.name} · {b.active ? "aktiv" : "inaktiv"}</strong><div className={styles.row}><button onClick={() => setBrand({ ...b })}>Marke bearbeiten</button><button disabled={busy} onClick={() => void run(async () => { await mutate({ kind: "active", entity: "brand", id: b.id, active: !b.active }); })}>{b.active ? "Marke deaktivieren" : "Marke aktivieren"}</button></div></li>)}</ul></section>}
    </>}
    {loaded && tab === "import" && <section className={styles.panel}>
      <h2>Quelldaten als inaktive Entwürfe übernehmen</h2>
      <p>Die vorhandene BSS-Prüfliste umfasst 120 Prüfpositionen. Historische Preise und gemeinsame Reihenartikelnummern bleiben ausschließlich Quellreferenzen. Setinhalte und Zubehörzuordnungen werden nicht erfunden. Wiederholungen überspringen bekannte Import-IDs und erhalten manuelle Änderungen.</p>
      <div className={styles.row}><button disabled={busy} aria-pressed={bundled} className={bundled ? styles.selected : ""} onClick={() => { setBundled(true); setPreview(null); }}>Vorhandene BSS-Prüfliste verwenden</button><a className={styles.button} href="/api/admin/ranzen/import">CSV-Vorlage herunterladen</a></div>
      <label>Eigene CSV-Datei<input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]; setPreview(null);
        if (file) void run(async () => { if (file.size > 2000000) throw new Error("CSV ist größer als 2 MB."); setCsv(await file.text()); setFileName(file.name); setBundled(false); });
      }}/></label>
      <p>{bundled ? "Quelle: BSS_Messe_Artikel_Pruefliste.csv mit vorhandenen Quellenbefunden" : "Quelle: " + fileName}</p>
      <button className={styles.primary} disabled={busy || (!bundled && !csv)} onClick={() => void run(importPreview)}>Importvorschau erstellen</button>
      {preview && <div className={styles.warning}><h3>Geprüfte Importvorschau</h3><p>{preview.report.rows} Zeilen · {preview.report.added} neue inaktive Entwürfe · {preview.report.skipped} bereits bekannt · {preview.report.excluded} ausgeschlossen</p>
        {preview.report.warnings.map(w => <p key={w}>{w}</p>)}
        <p>School Mood und Schul-/Zuckertüten werden nicht als neue Ranzenartikel übernommen. Keine automatische Freigabe oder Reaktivierung.</p>
        <button disabled={busy} onClick={() => void run(async () => {
          const result = await ranzenApi<CatalogRecord & { report: Report }>("/api/admin/ranzen/import", postJson({ revision: preview.revision, preview: false, ...(bundled ? { bundled: true } : { csv }) }));
          setRecord(result); setPreview(null); setMessage(result.report.added + " inaktive Entwürfe übernommen; " + result.report.skipped + " bekannte Positionen unverändert; " + result.report.excluded + " ausgeschlossen.");
        })}>Als inaktive Entwürfe übernehmen</button></div>}
      {!!c.excludedImports.length && <details><summary>{c.excludedImports.length} ausgeschlossene Quellenpositionen</summary><ul className={styles.contents}>{c.excludedImports.map(p => <li key={p.key}>{p.label} – {p.reason}</li>)}</ul></details>}
    </section>}
  </div>;
}
