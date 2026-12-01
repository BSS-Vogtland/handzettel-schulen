import { z } from "zod";

export const CATALOG_VERSION = 1;
export const RANZEN_CART_KEY = "handzettel_ranzen_cart_v1";
export const RANZEN_WORKSPACE_KEY = "handzettel_ranzen_workspace_v1";
const id = z.uuid();
const text = z.string().trim().max(160);
export const brandSchema = z.object({ id, name: text.min(1), active: z.boolean() }).strict();
const setContentsSchema = z.array(z.string().trim().min(1).max(200)).max(30);
export const modelSchema = z.object({ id, brandId: id, name: text.min(1), active: z.boolean(), setTemplate: setContentsSchema.optional() }).strict();
export const sourceSchema = z.object({
  key: z.string().max(300),
  location: z.string().max(300),
  originalNumber: z.string().max(300),
  historicalPriceCents: z.number().int().min(0).max(100000000).nullable(),
  originalDescription: z.string().max(2000),
  matrix: z.enum(["blocked", "unresolved", "no_block_visible", "unknown"]),
  findings: z.array(z.string().max(2000)).max(30),
}).strict();
export const productSchema = z.object({
  id,
  kind: z.enum(["set", "accessory"]),
  brandId: id,
  modelId: id.nullable(),
  name: text.min(1),
  design: text,
  sku: z.string().trim().max(80),
  description: z.string().trim().max(4000),
  imageUrl: z.string().trim().max(2000),
  priceCents: z.number().int().positive().max(100000000).nullable(),
  contents: setContentsSchema,
  contentsConfirmed: z.boolean(),
  availabilityConfirmed: z.boolean(),
  sourceReviewed: z.boolean(),
  reviewNote: z.string().trim().max(2000),
  compatibleModelIds: z.array(id).max(1000),
  compatibleVariantIds: z.array(id).max(1000),
  active: z.boolean(),
  source: sourceSchema.nullable(),
}).strict();
export const catalogSchema = z.object({
  schemaVersion: z.literal(CATALOG_VERSION),
  brands: z.array(brandSchema).max(200),
  models: z.array(modelSchema).max(2000),
  products: z.array(productSchema).max(5000),
  excludedImports: z.array(z.object({ key: z.string(), label: z.string(), reason: z.string() }).strict()).max(5000),
}).strict();
export type Brand = z.infer<typeof brandSchema>;
export type RanzenModel = z.infer<typeof modelSchema>;
export type RanzenProduct = z.infer<typeof productSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogRecord = { revision: number; data: Catalog; updated_at: string };
export class RanzenError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export const emptyCatalog = (): Catalog => ({ schemaVersion: 1, brands: [], models: [], products: [], excludedImports: [] });
export const normalized = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("de-DE");
export const excludedName = (value: string) => /school[\s-]*mood|(?:schul|zucker)t(?:ü|ue)ten?/i.test(value);
export const money = (cents: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
export const euroInput = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
export function parseEuro(value: string): number | null {
  const clean = value.trim();
  if (!clean) return null;
  if (!/^(?:0|[1-9]\d{0,6})(?:[,.]\d{1,2})?$/.test(clean))
    throw new RanzenError("Preis als Eurobetrag mit höchstens zwei Nachkommastellen eingeben, z. B. 249,95.");
  const [whole, fraction = ""] = clean.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 100000000)
    throw new RanzenError("Der Verkaufspreis muss größer als 0 und höchstens 1.000.000,00 € sein.");
  return cents;
}
export function validImageUrl(value: string): boolean {
  if (!value) return true;
  if (/^\/api\/ranzenmesse\/images\/[a-f0-9-]{36}$/.test(value)) return true;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
}
export function productLabel(product: RanzenProduct, catalog: Catalog) {
  return [catalog.brands.find(b => b.id === product.brandId)?.name, product.name, product.design].filter(Boolean).join(" · ");
}
export function productExcluded(product: RanzenProduct, catalog: Catalog) {
  return excludedName([
    catalog.brands.find(b => b.id === product.brandId)?.name || "",
    catalog.models.find(m => m.id === product.modelId)?.name || "",
    product.name, product.design,
  ].join(" "));
}
export function activationProblems(product: RanzenProduct, catalog: Catalog): string[] {
  const errors: string[] = [];
  if (productExcluded(product, catalog)) errors.push("School Mood sowie Schul- und Zuckertüten sind für diesen Bereich ausgeschlossen.");
  if (!product.sku) errors.push("Eindeutige Artikelnummer fehlt.");
  if (!product.priceCents) errors.push("Aktueller Verkaufspreis ist nicht freigegeben.");
  if (!product.availabilityConfirmed) errors.push("Aktuelle Lieferbarkeit muss bestätigt werden.");
  if (product.kind === "set") {
    if (!product.modelId || !product.design) errors.push("Modell und Design fehlen.");
    if (!product.contents.length || product.contents.every(c => /^\d+\s*[- ]?teilig$/i.test(c)))
      errors.push("Tatsächliche Setbestandteile einzeln eintragen; eine Teilezahl genügt nicht.");
    if (!product.contentsConfirmed) errors.push("Tatsächlichen Setinhalt bestätigen.");
  } else if (!product.compatibleModelIds.length && !product.compatibleVariantIds.length) {
    errors.push("Zubehör benötigt eine ausdrücklich geprüfte Modell- oder Designzuordnung.");
  }
  if (product.source && !product.sourceReviewed) errors.push("Importangaben sind noch nicht fachlich geprüft.");
  if (product.source && ["blocked", "unresolved", "unknown"].includes(product.source.matrix) && product.reviewNote.length < 8)
    errors.push("Sperrfelder/offene Quellenbefunde benötigen eine dokumentierte fachliche Klärung.");
  return errors;
}
export function selectable(product: RanzenProduct, catalog: Catalog): boolean {
  const brand = catalog.brands.find(b => b.id === product.brandId);
  const model = catalog.models.find(m => m.id === product.modelId);
  return product.active && !!brand?.active && (!product.modelId || !!model?.active)
    && activationProblems(product, catalog).length === 0;
}
export function compatible(accessory: RanzenProduct, variant: RanzenProduct) {
  return accessory.kind === "accessory" && variant.kind === "set"
    && (accessory.compatibleVariantIds.includes(variant.id) || (!!variant.modelId && accessory.compatibleModelIds.includes(variant.modelId)));
}
function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length) throw new RanzenError(label + " ist bereits vergeben.", 409);
}
export function validateCatalog(input: unknown): Catalog {
  const c = catalogSchema.parse(input);
  unique(c.brands.map(b => b.id), "Marken-ID");
  unique(c.brands.map(b => normalized(b.name)), "Marke");
  unique(c.models.map(m => m.id), "Modell-ID");
  unique(c.models.map(m => m.brandId + ":" + normalized(m.name)), "Modellname dieser Marke");
  unique(c.products.map(p => p.id), "Artikel-ID");
  unique(c.products.filter(p => p.sku).map(p => normalized(p.sku)), "Artikelnummer");
  unique(c.products.flatMap(p => p.source?.key ? [p.source.key] : []), "Import-ID");
  for (const m of c.models) if (!c.brands.some(b => b.id === m.brandId)) throw new RanzenError("Marke des Modells fehlt.");
  for (const p of c.products) {
    if (!c.brands.some(b => b.id === p.brandId)) throw new RanzenError("Marke des Artikels fehlt.");
    if (p.modelId && !c.models.some(m => m.id === p.modelId && m.brandId === p.brandId))
      throw new RanzenError("Modell und Marke passen nicht zusammen.");
    if (!validImageUrl(p.imageUrl)) throw new RanzenError("Nur HTTPS-Bilder oder Bilder aus dem geschützten Upload sind zulässig.");
    if (p.kind === "accessory" && p.contents.length) throw new RanzenError("Setbestandteile gehören zum Ranzenset, nicht zum kostenpflichtigen Zubehör.");
    if (p.kind === "set" && (p.compatibleModelIds.length || p.compatibleVariantIds.length))
      throw new RanzenError("Kompatibilitätszuordnungen sind nur für Zubehör vorgesehen.");
    for (const modelId of p.compatibleModelIds) if (!c.models.some(m => m.id === modelId)) throw new RanzenError("Zubehörzuordnung enthält ein unbekanntes Modell.");
    for (const variantId of p.compatibleVariantIds) if (!c.products.some(v => v.id === variantId && v.kind === "set")) throw new RanzenError("Zubehörzuordnung enthält kein gültiges Ranzenset.");
    if (p.active) {
      const problems = activationProblems(p, c);
      if (problems.length) throw new RanzenError(problems.join(" "));
    }
  }
  return c;
}
export function blankProduct(brandId: string, kind: "set" | "accessory" = "set"): RanzenProduct {
  return {
    id: crypto.randomUUID(), kind, brandId, modelId: null, name: "", design: "", sku: "", description: "",
    imageUrl: "", priceCents: null, contents: [], contentsConfirmed: false, availabilityConfirmed: false,
    sourceReviewed: false, reviewNote: "", compatibleModelIds: [], compatibleVariantIds: [], active: false, source: null,
  };
}
const productInputSchema = productSchema.omit({ source: true, priceCents: true }).extend({ priceEuro: z.string().max(30) }).strict();
export const mutationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("brand"), value: brandSchema }).strict(),
  z.object({ kind: z.literal("model"), value: modelSchema, newBrand: brandSchema.optional() }).strict(),
  z.object({ kind: z.literal("duplicateModel"), id, newId: id, name: text.min(1) }).strict(),
  z.object({ kind: z.literal("applyTemplate"), modelId: id, designIds: z.array(id).min(1).max(5000), confirmed: z.literal(true) }).strict(),
  z.object({ kind: z.literal("modelAccessory"), modelId: id, accessoryId: id, allDesigns: z.boolean(), designIds: z.array(id).max(1000), deactivate: z.boolean() }).strict(),
  z.object({ kind: z.literal("product"), value: productInputSchema }).strict(),
  z.object({ kind: z.literal("duplicate"), id }).strict(),
  z.object({ kind: z.literal("active"), entity: z.enum(["brand", "model", "product"]), id, active: z.boolean() }).strict(),
]);
export function changeCatalog(old: Catalog, input: unknown): { catalog: Catalog; changedId: string } {
  const op = mutationSchema.parse(input);
  const c = structuredClone(old);
  let changedId = "";
  const replace = <T extends { id: string }>(list: T[], value: T) => {
    const index = list.findIndex(v => v.id === value.id);
    if (index < 0) list.push(value); else list[index] = value;
    changedId = value.id;
  };
  if (op.kind === "brand") replace(c.brands, op.value);
  if (op.kind === "model") {
    const previous = c.models.find(model => model.id === op.value.id);
    if (op.newBrand) {
      if (previous || op.newBrand.id !== op.value.brandId || c.brands.some(brand => brand.id === op.newBrand!.id))
        throw new RanzenError("Eine neue Marke kann nur zusammen mit einem neuen Modell angelegt werden.");
      replace(c.brands, op.newBrand);
    }
    replace(c.models, { ...previous, ...op.value });
  }
  if (op.kind === "duplicateModel") {
    const previous = c.models.find(model => model.id === op.id);
    if (!previous) throw new RanzenError("Modell nicht gefunden.", 404);
    if (c.models.some(model => model.id === op.newId)) throw new RanzenError("Modell-ID ist bereits vergeben.", 409);
    replace(c.models, { ...previous, id: op.newId, name: op.name, active: false });
  }
  if (op.kind === "applyTemplate" || op.kind === "modelAccessory") {
    const model = c.models.find(item => item.id === op.modelId);
    if (!model) throw new RanzenError("Modell nicht gefunden.", 404);
    const designIds = new Set(c.products.filter(p => p.kind === "set" && p.modelId === model.id).map(p => p.id));
    if (new Set(op.designIds).size !== op.designIds.length || op.designIds.some(id => !designIds.has(id)))
      throw new RanzenError("Die Auswahl enthält ungültige Designs für dieses Modell.");
    if (op.kind === "applyTemplate") {
      if (!model.setTemplate?.length) throw new RanzenError("Dieses Modell hat keine Setvorlage.");
      const selected = new Set(op.designIds);
      for (const product of c.products) if (selected.has(product.id)) product.contents = [...model.setTemplate];
      changedId = model.id;
    } else {
      const accessory = c.products.find(p => p.kind === "accessory" && p.id === op.accessoryId);
      if (!accessory) throw new RanzenError("Zubehör nicht gefunden.", 404);
      if (op.allDesigns && op.designIds.length) throw new RanzenError("Alle Designs oder einzelne Designs auswählen.");
      accessory.compatibleModelIds = accessory.compatibleModelIds.filter(id => id !== model.id);
      accessory.compatibleVariantIds = accessory.compatibleVariantIds.filter(id => !designIds.has(id));
      if (op.allDesigns) accessory.compatibleModelIds.push(model.id);
      else accessory.compatibleVariantIds.push(...op.designIds);
      if (op.deactivate) accessory.active = false;
      changedId = accessory.id;
    }
  }
  if (op.kind === "product") {
    const previous = c.products.find(p => p.id === op.value.id);
    const { priceEuro, ...value } = op.value;
    replace(c.products, { ...value, priceCents: parseEuro(priceEuro), source: previous?.source || null });
  }
  if (op.kind === "duplicate") {
    const previous = c.products.find(p => p.id === op.id);
    if (!previous) throw new RanzenError("Vorlage nicht gefunden.", 404);
    const copyId = crypto.randomUUID();
    replace(c.products, {
      ...structuredClone(previous), id: copyId, sku: "", active: false,
      availabilityConfirmed: false, sourceReviewed: false, reviewNote: "",
      source: previous.source ? { ...previous.source, key: "copy:" + copyId } : null,
    });
  }
  if (op.kind === "active") {
    const collection = op.entity === "brand" ? c.brands : op.entity === "model" ? c.models : c.products;
    const value = collection.find(v => v.id === op.id);
    if (!value) throw new RanzenError("Eintrag nicht gefunden.", 404);
    value.active = op.active;
    changedId = value.id;
  }
  return { catalog: validateCatalog(c), changedId };
}
export function publicCatalog(catalog: Catalog): Catalog {
  return {
    ...catalog, excludedImports: [],
    brands: catalog.brands.filter(b => b.active && !excludedName(b.name)),
    models: catalog.models.filter(m => m.active && !excludedName(m.name) &&
      catalog.brands.some(b => b.id === m.brandId && b.active && !excludedName(b.name)))
      .map(({ id, brandId, name, active }) => ({ id, brandId, name, active })),
    products: catalog.products.filter(p => selectable(p, catalog)).map(p => ({ ...p, source: null, reviewNote: "" })),
  };
}
export const lineRequestSchema = z.object({
  lineId: id, productId: id, quantity: z.number().int().min(1).max(99), parentLineId: id.nullable(),
}).strict();
export const snapshotSchema = z.object({
  productId: id, kind: z.enum(["set", "accessory"]), name: z.string(), brand: z.string(), model: z.string(),
  design: z.string(), sku: z.string(), imageUrl: z.string(), description: z.string(),
  contents: z.array(z.string()), priceCents: z.number().int().positive().max(100000000),
}).strict();
export type Snapshot = z.infer<typeof snapshotSchema>;
export type DraftLine = z.infer<typeof lineRequestSchema> & { snapshot: Snapshot };
export type Draft = { id: string; revision: number; title: string; status: "draft"; lines: DraftLine[]; totalCents: number; updatedAt: string };
export const draftRequestSchema = z.object({
  id, revision: z.number().int().min(0), title: z.string().trim().min(1).max(100),
  lines: z.array(lineRequestSchema).max(100),
}).strict();
export type DraftInput = z.infer<typeof draftRequestSchema>;
export function snapshotProduct(p: RanzenProduct, c: Catalog): Snapshot {
  if (!p.priceCents) throw new RanzenError("Verkaufspreis fehlt.");
  return {
    productId: p.id, kind: p.kind, name: p.name, brand: c.brands.find(b => b.id === p.brandId)?.name || "",
    model: c.models.find(m => m.id === p.modelId)?.name || "", design: p.design, sku: p.sku,
    imageUrl: p.imageUrl, description: p.description, contents: [...p.contents], priceCents: p.priceCents,
  };
}
export const totalCents = (lines: DraftLine[]) => lines.reduce((total, line) => total + line.quantity * line.snapshot.priceCents, 0);
export function prepareDraft(input: unknown, c: Catalog, previous: Draft | null): Draft {
  const request = draftRequestSchema.parse(input);
  if (previous && (request.id !== previous.id || request.revision !== previous.revision))
    throw new RanzenError("Dieser Entwurf wurde inzwischen geändert. Neu laden, bevor du weiter speicherst.", 409);
  if (!previous && request.revision !== 0) throw new RanzenError("Entwurf nicht gefunden.", 404);
  unique(request.lines.map(l => l.lineId), "Positions-ID");
  const lines: DraftLine[] = request.lines.map(line => {
    const prior = previous?.lines.find(l => l.lineId === line.lineId);
    const product = c.products.find(p => p.id === line.productId);
    if (prior) {
      if (prior.productId !== line.productId || prior.parentLineId !== line.parentLineId)
        throw new RanzenError("Gespeicherte Positionen dürfen nicht einem anderen Artikel zugeordnet werden.");
      if ((!product || !selectable(product, c)) && line.quantity > prior.quantity)
        throw new RanzenError("Nicht mehr verfügbare Positionen können nur reduziert oder entfernt werden.");
      return { ...line, snapshot: structuredClone(prior.snapshot) };
    }
    if (!product || !selectable(product, c)) throw new RanzenError("Ein Artikel ist nicht mehr auswählbar. Katalog aktualisieren.");
    return { ...line, snapshot: snapshotProduct(product, c) };
  });
  for (const line of lines) {
    if (line.snapshot.kind === "set") {
      if (line.parentLineId) throw new RanzenError("Ranzensets dürfen keine Zubehörposition sein.");
      continue;
    }
    const parent = lines.find(l => l.lineId === line.parentLineId && l.snapshot.kind === "set");
    if (!parent) throw new RanzenError("Zubehör benötigt ein zugehöriges Ranzenset im Warenkorb.");
    const prior = previous?.lines.find(l => l.lineId === line.lineId);
    if (!prior || line.quantity > prior.quantity) {
      const accessory = c.products.find(p => p.id === line.productId);
      const variant = c.products.find(p => p.id === parent.productId);
      if (!accessory || !variant || !selectable(accessory, c) || !selectable(variant, c) || !compatible(accessory, variant))
        throw new RanzenError("Dieses Zubehör ist für das gewählte Set nicht ausdrücklich freigegeben.");
    }
  }
  return { id: request.id, title: request.title, revision: request.revision + 1, status: "draft", lines, totalCents: totalCents(lines), updatedAt: new Date().toISOString() };
}
export function draftWarnings(draft: Draft, catalog: Catalog): string[] {
  return draft.lines.flatMap(line => {
    const p = catalog.products.find(p => p.id === line.productId);
    if (!p || !selectable(p, catalog)) return [line.snapshot.name + ": inzwischen nicht mehr auswählbar. Der gespeicherte Stand bleibt erhalten."];
    if (p.priceCents !== line.snapshot.priceCents || JSON.stringify(p.contents) !== JSON.stringify(line.snapshot.contents))
      return [line.snapshot.name + ": Preis oder Setinhalt wurde geändert. Der Entwurf zeigt weiterhin seinen gespeicherten Stand."];
    if (line.parentLineId) {
      const parent = draft.lines.find(l => l.lineId === line.parentLineId);
      const variant = catalog.products.find(v => v.id === parent?.productId);
      if (!variant || !compatible(p, variant)) return [line.snapshot.name + ": Zubehörzuordnung ist inzwischen nicht mehr freigegeben."];
    }
    return [];
  });
}
