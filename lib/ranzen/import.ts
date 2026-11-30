import { createHash } from "node:crypto";
import { blankProduct, emptyCatalog, excludedName, normalized, parseEuro, RanzenError, validateCatalog, type Catalog, type RanzenProduct } from "./domain.ts";

export type ReviewSource = {
  drafts: Array<{
    source: Record<string, string>;
    matrix: "blocked" | "unresolved" | "no_block_visible";
    findings: string[];
  }>;
};
export type ImportResult = { catalog: Catalog; added: number; skipped: number; excluded: number; warnings: string[] };
const historicalHeaders = ["Marke", "Kategorie", "Modell / Produkt", "Motiv / Variante", "Artikelnummer laut Vorlage", "Vorlagenpreis EUR"];
const currentHeaders = ["Import-ID", "Marke", "Art", "Modell", "Design", "Bezeichnung", "Artikelnummer", "Beschreibung", "Setinhalt", "Bild-URL", "Historischer Preis EUR"];
export const IMPORT_TEMPLATE = currentHeaders.join(";") + "\r\n";

export function parseCsv(csv: string): Record<string, string>[] {
  if (csv.length > 2000000) throw new RanzenError("CSV ist zu groß (maximal 2 MB Text).");
  const text = csv.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const separator = (first.match(/;/g)?.length || 0) > (first.match(/,/g)?.length || 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, endedQuote = false;
  const endField = () => { row.push(field); field = ""; endedQuote = false; };
  const endRow = () => { endField(); if (row.some(v => v.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; endedQuote = true; }
      } else field += char;
    } else if (char === '"') {
      if (field || endedQuote) throw new RanzenError("CSV enthält ein ungültiges Anführungszeichen.");
      quoted = true;
    } else if (char === separator) endField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      if (endedQuote) {
        if (!/\s/.test(char)) throw new RanzenError("CSV enthält Text hinter einem abgeschlossenen Feld.");
      } else field += char;
    }
  }
  if (quoted) throw new RanzenError("CSV enthält ein nicht geschlossenes Textfeld.");
  if (field || row.length || endedQuote) endRow();
  const headers = rows.shift()?.map(s => s.trim());
  if (!headers?.length || new Set(headers).size !== headers.length) throw new RanzenError("CSV-Spalten fehlen oder sind doppelt.");
  if (!historicalHeaders.every(h => headers.includes(h)) && !currentHeaders.every(h => headers.includes(h)))
    throw new RanzenError("Unbekanntes CSV-Format. Die BSS-Prüfliste oder die Ranzen-Importvorlage verwenden.");
  if (rows.length > 5000) throw new RanzenError("Höchstens 5000 Prüfpositionen pro Import.");
  return rows.map((cells, index) => {
    if (cells.length !== headers.length) throw new RanzenError("CSV-Zeile " + (index + 2) + " hat eine abweichende Spaltenzahl.");
    return Object.fromEntries(headers.map((h, i) => [h, cells[i].trim()]));
  });
}
const values = (r: Record<string, string>) => ({
  brand: r["Marke"] || "",
  kind: r["Kategorie"] ? (r["Kategorie"] === "Schulranzen-Set" ? "set" : r["Kategorie"] === "Zubehör" ? "accessory" : "") : r["Art"] === "Set" ? "set" : r["Art"] === "Zubehör" ? "accessory" : "",
  model: r["Modell / Produkt"] || r["Modell"] || "",
  design: r["Motiv / Variante"] || r["Design"] || "",
  name: r["Bezeichnung"] || r["Modell / Produkt"] || r["Modell"] || "",
});
function sourceKey(row: Record<string, string>) {
  const v = values(row);
  const identity = row["Import-ID"] ? ["import-id", normalized(row["Import-ID"])] : [v.brand, v.kind, v.model, v.design, v.name].map(normalized);
  return "ranzen-csv-v1:" + createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}
export function importRows(rows: Record<string, string>[], current: Catalog = emptyCatalog(), review?: ReviewSource): ImportResult {
  const catalog = structuredClone(current);
  const result: ImportResult = { catalog, added: 0, skipped: 0, excluded: 0, warnings: [] };
  const known = new Set([...catalog.products.flatMap(p => p.source?.key ? [p.source.key] : []), ...catalog.excludedImports.map(p => p.key)]);
  const findings = new Map(review?.drafts.map(d => [sourceKey(d.source), d]));
  for (const [index, row] of rows.entries()) {
    const v = values(row);
    if (!v.brand || !v.name || !v.kind) throw new RanzenError("Zeile " + (index + 2) + ": Marke, Bezeichnung oder Artikelart fehlt/ist unbekannt.");
    const key = sourceKey(row);
    if (known.has(key)) { result.skipped++; continue; }
    known.add(key);
    if (excludedName([v.brand, v.model, v.name, v.design].join(" "))) {
      catalog.excludedImports.push({ key, label: [v.brand, v.name, v.design].filter(Boolean).join(" · "), reason: "Für diesen Ranzenablauf ausgeschlossen; Quelldaten bleiben erhalten." });
      result.excluded++;
      continue;
    }
    let brand = catalog.brands.find(b => normalized(b.name) === normalized(v.brand));
    if (!brand) { brand = { id: crypto.randomUUID(), name: v.brand, active: false }; catalog.brands.push(brand); }
    let modelId: string | null = null;
    if (v.kind === "set") {
      if (!v.model) throw new RanzenError("Zeile " + (index + 2) + ": Ranzenmodell fehlt.");
      let model = catalog.models.find(m => m.brandId === brand.id && normalized(m.name) === normalized(v.model));
      if (!model) { model = { id: crypto.randomUUID(), brandId: brand.id, name: v.model, active: false }; catalog.models.push(model); }
      modelId = model.id;
    }
    let historicalPriceCents: number | null = null;
    const price = row["Vorlagenpreis EUR"] || row["Historischer Preis EUR"] || "";
    try { historicalPriceCents = parseEuro(price); } catch { result.warnings.push("Zeile " + (index + 2) + ": unklarer Vorlagenpreis bleibt nur als Text erhalten."); }
    const checked = findings.get(key);
    const item: RanzenProduct = {
      ...blankProduct(brand.id, v.kind as "set" | "accessory"),
      modelId, name: v.name, design: v.design,
      description: row["Beschreibung"] || row["Hinweis"] || "",
      imageUrl: row["Bild-URL"] || "",
      contents: v.kind === "set" ? (row["Setinhalt"] || "").split("|").map(s => s.trim()).filter(Boolean) : [],
      source: {
        key, location: row["Quelle"] || "CSV-Zeile " + (index + 2),
        originalNumber: row["Artikelnummer laut Vorlage"] || row["Artikelnummer"] || "",
        historicalPriceCents,
        originalDescription: [v.model, v.design, price ? "Historischer Vorlagenpreis: " + price + " EUR" : "", row["Hinweis"] || ""].filter(Boolean).join(" · "),
        matrix: checked?.matrix || "unknown",
        findings: checked?.findings || ["Aktuelle Varianten-SKU, Lieferbarkeit, Setinhalt, Verkaufspreis und gegebenenfalls Zubehör-Kompatibilität sind ungeprüft."],
      },
    };
    // Never adopt source prices as sale prices, activate data, infer contents or link accessories.
    catalog.products.push(item);
    result.added++;
  }
  result.catalog = validateCatalog(catalog);
  return result;
}
