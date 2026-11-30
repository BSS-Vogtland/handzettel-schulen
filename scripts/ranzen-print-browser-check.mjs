import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { connect } from "./ranzen-orders-fixture.mjs";
import { previewSettings } from "./ranzen-preview.mjs";

const base = "http://127.0.0.1:4337";
const output = "output/ranzen/druckpruefung";
const api = await connect(base);
const short = (await api("/api/ranzenmesse/orders")).orders.find(order => order.number === "RZ-00000034");
expect(short?.totalCents).toBe(55480);
expect(short.customer.email).toMatch(/@example\.invalid$/);

async function createLongOrder() {
  let catalog = await api("/api/admin/ranzen/catalog");
  const mutate = async operation => {
    catalog = await api("/api/admin/ranzen/catalog", { revision: catalog.revision, operation });
  };
  const unique = randomUUID().slice(0, 8);
  const brand = { id: randomUUID(), name: `TEST Druckprüfung ${unique}`, active: true };
  const model = { id: randomUUID(), brandId: brand.id, active: true,
    name: "TEST Schulranzenmodell mit besonders langem Namen für die Prüfung mehrzeiliger Druckpositionen" };
  await mutate({ kind: "brand", value: brand });
  await mutate({ kind: "model", value: model });
  const products = [];
  for (let n = 0; n < 8; n++) {
    const set = n % 2 === 0;
    const value = {
      id: randomUUID(), kind: set ? "set" : "accessory", brandId: brand.id, modelId: set ? model.id : null,
      sku: `TEST-DRUCK-${unique}-${n}`,
      name: set ? `TEST Ranzenset ${n + 1}` : `TEST Zubehör ${n + 1}`,
      design: "TEST Sternbilder und leuchtende Farben zur Prüfung des Umbruchs langer Motivbezeichnungen",
      description: ("Synthetische Beschreibung. Die Artikelmerkmale und Testpreise dienen ausschließlich der A4-Druckprüfung. ").repeat(4),
      imageUrl: "", priceEuro: set ? "199,95" : "19,95",
      contents: set ? Array.from({ length: 11 }, (_, i) => `TEST Set ${n + 1} Bestandteil ${i + 1} – Ausführliche Beschreibung mit langen Wörtern zur Prüfung des Zeilenumbruchs`) : [],
      contentsConfirmed: set, availabilityConfirmed: true, sourceReviewed: false, reviewNote: "",
      compatibleModelIds: set ? [] : [model.id], compatibleVariantIds: [], active: true,
    };
    await mutate({ kind: "product", value });
    products.push(value);
  }
  const completionId = randomUUID();
  const lines = products.map((product, index) => ({
    lineId: randomUUID(), productId: product.id, quantity: index % 2 === 0 ? 2 : 1, parentLineId: null,
  }));
  for (let n = 1; n < lines.length; n += 2) lines[n].parentLineId = lines[n - 1].lineId;
  const snapshots = catalog.data.products.filter(product => products.some(value => value.id === product.id));
  const draft = {
    id: completionId, revision: 0, title: "TEST Druckprüfung", status: "draft",
    totalCents: lines.reduce((total, line) => total + line.quantity * snapshots.find(product => product.id === line.productId).priceCents, 0),
    updatedAt: new Date().toISOString(),
    lines: lines.map(line => {
      const product = snapshots.find(item => item.id === line.productId);
      const { id, kind, name, design, sku, imageUrl, description, contents, priceCents } = product;
      return { ...line, snapshot: { productId: id, kind, name, brand: brand.name, model: product.modelId ? model.name : "",
        design, sku, imageUrl, description, contents, priceCents } };
    }),
  };
  const input = {
    completionId, customer: { name: "TEST Kunde Mehrseitendruck", email: "ranzen-druck@example.invalid", phone: "0000 000000" },
    draft, fulfillment: lines.map(line => ({ lineId: line.lineId, immediate: 1 })),
  };
  const { token } = await api("/api/ranzenmesse/orders", input);
  const { order } = await api("/api/ranzenmesse/orders", { ...input, confirmed: token });
  // Change the catalog after saving to verify that both prints use the stored snapshot.
  await mutate({ kind: "product", value: { ...products[0], priceEuro: "299,95", contents: ["TEST nachträglich geänderter Setinhalt"] } });
  await mutate({ kind: "active", entity: "brand", id: brand.id, active: false });
  const imports = catalog.data.products.filter(product => product.source?.key.startsWith("ranzen-csv-v1:"));
  expect(imports).toHaveLength(118);
  expect(imports.every(product => !product.active && !product.sourceReviewed && product.priceCents === null)).toBeTruthy();
  return order;
}

const long = process.argv[2]
  ? (await api(`/api/ranzenmesse/orders?id=${encodeURIComponent(process.argv[2])}`)).order
  : await createLongOrder();
expect(long.customer.email).toBe("ranzen-druck@example.invalid");
const browser = await chromium.launch({ chromiumSandbox: true });
const money = cents => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
const path = id => `/admin/ranzen/auftraege/druck/${id}`;
const ordersBefore = await api("/api/ranzenmesse/orders");

async function checkPrint(page, order, reprint, filename) {
  const sheet = page.getByRole("main");
  await expect(sheet.getByRole("heading", { name: "Bestellschein Ranzenmesse" })).toBeVisible();
  await expect(sheet.getByText(order.number, { exact: true })).toBeVisible();
  await expect(sheet.getByText(order.customer.name, { exact: true })).toBeVisible();
  await expect(sheet.locator("time")).toHaveAttribute("datetime", order.createdAt);
  await expect(sheet.getByText("Zahlung an der Messekasse noch offen.", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("region", { name: "Gesamtbetrag und Kassenvermerk" })).toContainText(money(order.totalCents));
  await expect(sheet.getByText("Nachdruck", { exact: true })).toHaveCount(reprint ? 1 : 0);
  const groups = sheet.locator("tbody");
  await expect(groups).toHaveCount(order.lines.length);
  for (const [index, line] of order.lines.entries()) {
    const rows = groups.nth(index).getByRole("row");
    const priceRow = rows.first();
    await expect(priceRow).toContainText(line.snapshot.name);
    await expect(priceRow).toContainText(line.snapshot.design);
    if (line.snapshot.model) await expect(priceRow).toContainText(line.snapshot.model);
    await expect(priceRow).toContainText(`Zur Mitnahme auf der Messe vorgesehen: ${line.immediate}`);
    await expect(priceRow).toContainText(`Zur späteren Abholung im Laden vorgesehen: ${line.pickup}`);
    await expect(priceRow).toContainText(`Ausgabe bestätigt: 0 von ${line.quantity}`);
    await expect(priceRow.getByRole("cell").nth(2)).toHaveText(money(line.snapshot.priceCents));
    await expect(priceRow.getByRole("cell").nth(3)).toHaveText(money(line.quantity * line.snapshot.priceCents));
    for (const value of line.snapshot.contents) await expect(groups.nth(index)).toContainText(`Im Set enthalten · ${value}`);
  }
  await expect(sheet.getByText("TEST nachträglich geänderter Setinhalt")).toHaveCount(0);
  await page.evaluate(() => document.images[0].decode());
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: "Druckansicht" })).toBeHidden();
  await page.pdf({ path: `${output}/${filename}`, preferCSSPageSize: true });
  await page.emulateMedia({ media: "screen" });
}

try {
  const anonymous = await browser.newContext();
  for (const suffix of ["", "?nachdruck=1"]) {
    const response = await anonymous.request.get(base + path(short.id) + suffix);
    expect(response.url()).toContain("/admin/login");
    expect(await response.text()).not.toContain(short.customer.email);
  }
  await anonymous.close();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const { ADMIN_USER, ADMIN_PASSWORD } = await previewSettings();
  await page.goto(base + "/admin/login?next=/admin/ranzen");
  await page.getByRole("button", { name: "Nur notwendige", exact: true }).click({ timeout: 5000 }).catch(() => {});
  await page.locator("input[autocomplete=username]").fill(ADMIN_USER);
  await page.locator("input[autocomplete=current-password]").fill(ADMIN_PASSWORD);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(base + "/admin/ranzen");
  await mkdir(output, { recursive: true });
  await page.goto(`${base}/admin/ranzen/auftraege?id=${short.id}`);
  await page.getByRole("link", { name: "Bestellschein drucken", exact: true }).click();
  await expect(page).toHaveURL(base + path(short.id));
  await checkPrint(page, short, false, `${short.number}-bestellschein.pdf`);
  await page.reload();
  await expect(page.getByText(short.number, { exact: true })).toBeVisible();
  // Simulate a canceled browser print with no physical output.
  await page.evaluate(() => { window.print = () => { document.body.dataset.printInvoked = "true"; }; });
  await page.getByRole("button", { name: "Drucken oder als PDF speichern" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-print-invoked", "true");
  await page.getByRole("link", { name: "Zum Auftrag" }).click();
  await page.getByRole("link", { name: "Nachdruck", exact: true }).click();
  await expect(page).toHaveURL(base + path(short.id) + "?nachdruck=1");
  await checkPrint(page, short, true, `${short.number}-nachdruck.pdf`);
  await page.goto(base + path(long.id));
  await checkPrint(page, long, false, `${long.number}-mehrseitig.pdf`);
  expect(await api("/api/ranzenmesse/orders")).toEqual(ordersBefore);
  console.log(JSON.stringify({ short: short.number, long: long.number, longId: long.id, files: 3, statusUnchanged: true }));
} finally {
  await browser.close();
}
