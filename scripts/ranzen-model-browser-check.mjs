import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { compatible, prepareDraft } from "../lib/ranzen/domain.ts";
import { seed } from "./ranzen-orders-fixture.mjs";
import { previewSettings } from "./ranzen-preview.mjs";

const base = "http://127.0.0.1:4338";
const { api, products } = await seed(base);
const catalog = async () => (await api("/api/admin/ranzen/catalog")).data;
const initial = await catalog();
const accessory = products.find(product => product.kind === "accessory");
const brand = initial.brands.find(item => item.id === products.find(product => product.kind === "set").brandId);
const tag = randomUUID().slice(0, 7);
const name = "TEST Modell " + tag;
const motif = "TEST Motiv " + tag;
const template = ["TEST Ranzen", "TEST Beutel"].join(String.fromCharCode(10));
const browser = await chromium.launch({ chromiumSandbox: true });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const credentials = await previewSettings();
  await page.goto(base + "/admin/login?next=/admin/ranzen");
  await page.getByRole("button", { name: "Nur notwendige", exact: true }).click({ timeout: 2500 }).catch(() => {});
  await page.locator("input[autocomplete=username]").fill(credentials.ADMIN_USER);
  await page.locator("input[autocomplete=current-password]").fill(credentials.ADMIN_PASSWORD);
  await page.locator("button[type=submit]").click();
  await expect(page.getByRole("heading", { name: "Modelle", exact: true })).toBeVisible({ timeout: 90000 });
  const models = page.getByRole("region", { name: "Modelle verwalten", exact: true });
  const cards = page.locator("[data-product-id]");
  const button = name => page.getByRole("button", { name, exact: true });
  const saved = () => expect(page.getByRole("status")).toContainText("Änderung gespeichert");
  const offered = async id => (await api("/api/ranzenmesse/catalog")).data.products.some(item => item.id === id);
  await expect(cards).toHaveCount(0);
  await models.getByLabel("Markenfilter").selectOption(brand.id);
  await button("Neues Modell").click();
  await expect(models.getByLabel("Marke des Modells")).toHaveValue(brand.id);
  await models.getByLabel("Modellname").fill(name);
  await models.getByLabel(/Gemeinsame Setvorlage/).fill(template);
  await models.getByLabel("Modell aktiv", { exact: true }).check();
  await button("Modell speichern").click();
  await saved();
  await button("Zur Modellübersicht").click();
  await expect(models.getByLabel("Markenfilter")).toHaveValue(brand.id);
  await models.getByLabel("Modell suchen").fill(name);
  await expect(button("Modell öffnen")).toHaveCount(1);
  await button("Modell öffnen").click();
  await expect(cards).toHaveCount(0);

  await button("Neues Design").click();
  const editor = page.getByRole("region", { name: "Artikel bearbeiten", exact: true });
  const content = editor.getByLabel(/Enthaltene Setbestandteile/);
  await expect(content).toHaveValue(template);
  await editor.getByLabel("Design / Motiv", { exact: true }).fill(motif);
  await editor.getByLabel("Artikelnummer / SKU").fill("TEST-MODEL-" + tag);
  await editor.getByLabel("Verkaufspreis in Euro").fill("215,50");
  await content.fill("TEST Einzelinhalt");
  await editor.getByLabel("Tatsächlicher Setinhalt ist fachlich bestätigt").check();
  await editor.getByLabel("Aktuelle Lieferbarkeit ist bestätigt").check();
  await editor.getByLabel(/Dieses Design/).check();
  await button("Artikel speichern").click();
  await saved();
  await button("Editor schließen").click();
  await expect(cards).toHaveCount(1);
  await button("Als Vorlage duplizieren").click();
  await expect(editor.getByLabel("Artikelnummer / SKU")).toHaveValue("");
  await expect(content).toHaveValue("TEST Einzelinhalt");
  await editor.getByLabel("Design / Motiv", { exact: true }).fill(motif + " Kopie");
  await editor.getByLabel("Artikelnummer / SKU").fill("test-model-" + tag);
  await button("Artikel speichern").click();
  await expect(page.locator('[role="alert"]').filter({ hasText: "Artikelnummer" })).toBeVisible();
  await editor.getByLabel("Artikelnummer / SKU").fill("TEST-COPY-" + tag);
  await button("Artikel speichern").click();
  await saved();
  await button("Editor schließen").click();
  await expect(cards).toHaveCount(2);
  const designs = await catalog();
  const model = designs.models.find(item => item.name === name);
  const design = designs.products.find(item => item.design === motif);
  const copy = designs.products.find(item => item.design === motif + " Kopie");
  expect(copy.id).not.toBe(design.id);
  expect(copy.modelId).toBe(model.id);

  const completionId = randomUUID(), lineId = randomUUID();
  const draft = prepareDraft({ id: completionId, revision: 0, title: "TEST Modellhistorie", lines: [
    { lineId, productId: design.id, quantity: 1, parentLineId: null },
  ] }, designs, null);
  const input = {
    completionId, customer: { name: "TEST Modellhistorie", email: "ranzen-modell@example.invalid" },
    draft, fulfillment: [{ lineId, immediate: 1 }],
  };
  const { token } = await api("/api/ranzenmesse/orders", input);
  const { order } = await api("/api/ranzenmesse/orders", { ...input, confirmed: token });

  await button("Modell bearbeiten").click();
  await models.getByLabel(/Gemeinsame Setvorlage/).fill("TEST Neue Vorlage");
  await button("Modell speichern").click();
  await saved();
  expect((await catalog()).products.find(item => item.id === design.id).contents).toEqual(design.contents);
  await page.getByText("Setvorlage auf ausgewählte Designs übertragen", { exact: true }).click();
  const bulk = page.locator("details").filter({ hasText: "Setvorlage auf ausgewählte Designs übertragen" });
  await bulk.getByLabel(motif, { exact: true }).check();
  await expect(bulk.getByText("Betroffen (1): " + motif, { exact: true })).toBeVisible();
  await expect(button("Vorlage übertragen")).toBeDisabled();
  await bulk.getByLabel("Setinhalte dieser Designs durch die Modellvorlage ersetzen").check();
  await button("Vorlage übertragen").click();
  await saved();
  const after = await catalog();
  expect(after.products.find(item => item.id === design.id).contents).toEqual(["TEST Neue Vorlage"]);
  expect(after.products.find(item => item.id === copy.id).contents).toEqual(copy.contents);

  const accessories = page.getByRole("region", { name: "Passendes Zubehör", exact: true });
  await accessories.getByLabel("Zubehörartikel auswählen").selectOption(accessory.id);
  await accessories.getByLabel(motif, { exact: true }).check();
  await button("Zuordnung speichern").click();
  await saved();
  const assigned = (await catalog()).products.find(item => item.id === accessory.id);
  expect(compatible(assigned, design)).toBe(true);
  expect(compatible(assigned, copy)).toBe(false);
  expect(assigned.compatibleModelIds).toEqual(accessory.compatibleModelIds);
  await accessories.getByLabel(motif, { exact: true }).uncheck();
  await button("Zuordnung speichern").click();
  await saved();
  expect((await catalog()).products.find(item => item.id === accessory.id)).toEqual(accessory);

  expect(await offered(design.id)).toBe(true);
  await button("Design deaktivieren").click();
  await saved();
  expect(await offered(design.id)).toBe(false);
  await cards.filter({ hasText: motif }).first().getByRole("button", { name: "Design aktivieren" }).click();
  await saved();
  await button("Modell deaktivieren").click();
  await saved();
  expect(await offered(design.id)).toBe(false);
  expect((await catalog()).products.find(item => item.id === design.id).active).toBe(true);
  await button("Modell aktivieren").click();
  await saved();
  await button("Zur Modellübersicht").click();
  await button("Marken verwalten").click();
  const brandRow = page.getByRole("listitem").filter({ has: button("Marke bearbeiten"), hasText: brand.name });
  await brandRow.getByRole("button", { name: "Marke deaktivieren" }).click();
  await saved();
  expect(await offered(design.id)).toBe(false);
  await brandRow.getByRole("button", { name: "Marke aktivieren" }).click();
  await saved();

  await button("Modell duplizieren").click();
  await button("Modell speichern").click();
  await saved();
  expect((await catalog()).models.find(item => item.name === name + " (Kopie)")).toMatchObject({ active: false, setTemplate: ["TEST Neue Vorlage"] });
  await expect(cards).toHaveCount(0);
  await button("Zur Modellübersicht").click();
  await button("Neues Modell").click();
  await models.getByLabel("Marke des Modells").selectOption("new");
  await models.getByLabel("Name der neuen Marke").fill("TEST Neue Marke " + tag);
  await models.getByLabel("Modellname").fill("TEST Modell neue Marke " + tag);
  await button("Modell speichern").click();
  await saved();

  expect((await api("/api/ranzenmesse/orders?id=" + order.id)).order).toEqual(order);
  await page.goto(base + "/admin/ranzen/auftraege?id=" + order.id);
  await page.getByRole("link", { name: "Bestellschein drucken" }).click();
  await expect(page.getByText(/TEST Einzelinhalt/)).toBeVisible();
  await expect(page.getByText(/TEST Neue Vorlage/)).toHaveCount(0);
  const imports = (await catalog()).products.filter(item => item.source?.key.startsWith("ranzen-csv-v1:"));
  expect(imports).toHaveLength(118);
  expect(imports.every(item => !item.active && !item.sourceReviewed && item.priceCents === null)).toBe(true);
  console.log(JSON.stringify({ browserPassed: true, model: name, snapshotOrder: order.number, inactiveImportDrafts: imports.length }));
} finally {
  await browser.close();
}
