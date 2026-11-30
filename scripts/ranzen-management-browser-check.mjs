import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { prepareDraft } from "../lib/ranzen/domain.ts";
import { seed, connect } from "./ranzen-orders-fixture.mjs";
import { previewSettings } from "./ranzen-preview.mjs";

const base = "http://127.0.0.1:4337";
const endpoint = base + "/api/ranzenmesse/orders";
const managementPath = "/admin/ranzen/auftraege";
const proofFile = "tmp/ranzen-management-proof.json";
const restart = process.argv.includes("--verify-restart");
const api = await connect(base);
const detail = id => api(`/api/ranzenmesse/orders?id=${id}`);
const browser = await chromium.launch({ chromiumSandbox: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + "/admin/login?next=" + managementPath);
  await page.getByRole("button", { name: "Nur notwendige", exact: true }).click({ timeout: 5000 }).catch(() => {});
  const credentials = await previewSettings();
  await page.locator('input[autocomplete="username"]').fill(credentials.ADMIN_USER);
  await page.locator('input[autocomplete="current-password"]').fill(credentials.ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(base + managementPath);

  async function openOrder(order, tab = page) {
    await tab.goto(`${base}${managementPath}?id=${order.id}`);
    await expect(tab.getByRole("heading", { name: order.number, exact: true })).toBeVisible({ timeout: 90000 });
  }

  if (restart) {
    const proof = JSON.parse(await readFile(proofFile, "utf8"));
    for (const item of proof.tested) expect(await detail(item.order.id)).toEqual(item);
    const mixed = proof.tested.find(item => item.order.customer.name.includes("Gemischter Auftrag"));
    await openOrder(mixed.order);
    await expect(page.getByText("Vollständig ausgegeben", { exact: true })).toBeVisible();
    await page.getByText(/Erfassungshistorie/).click();
    await expect(page.getByText("Grund: TEST versehentlich erfasst", { exact: true })).toBeVisible();
    console.log(JSON.stringify({ restartVerified: proof.tested.map(item => item.order.number), samples: proof.samples }));
  } else {
    const { products } = await seed(base);
    const catalog = (await api("/api/admin/ranzen/catalog")).data;
    const imports = catalog.products.filter(product => product.source?.key.startsWith("ranzen-csv-v1:"));
    expect(imports).toHaveLength(118);
    expect(imports.every(product => !product.active && !product.sourceReviewed && product.priceCents === null)).toBeTruthy();
    const set = products.find(product => product.kind === "set");
    const accessory = products.find(product => product.kind === "accessory");
    const run = randomUUID().slice(0, 5);
    async function create(label, quantity, immediate, extra = false) {
      const id = randomUUID();
      const setLine = { lineId: randomUUID(), productId: set.id, quantity, parentLineId: null };
      const lines = extra
        ? [setLine, { lineId: randomUUID(), productId: accessory.id, quantity: 1, parentLineId: setLine.lineId }]
        : [setLine];
      const draft = prepareDraft({ id, title: "TEST Verwaltung", revision: 0, lines }, catalog, null);
      const input = {
        completionId: id, draft, customer: { name: `TEST ${label} ${run}`, email: "ranzen-verwaltung@example.invalid" },
        fulfillment: lines.map((line, index) => ({ lineId: line.lineId, immediate: index === 0 ? immediate : 0 })),
      };
      const { token } = await api("/api/ranzenmesse/orders", input);
      return (await api("/api/ranzenmesse/orders", { ...input, confirmed: token })).order;
    }

    const paid = await create("Zahlungsabgleich", 1, 1);
    const mixed = await create("Gemischter Auftrag", 3, 1, true);
    const quick = await create("Vollständige Mitnahme", 1, 1);
    const race = await create("Gleichzeitige Bearbeitung", 3, 3);
    const samples = await Promise.all([
      create("Zum Ausprobieren Messe", 1, 1),
      create("Zum Ausprobieren Abholung", 3, 1, true),
    ]);
    const orderCount = (await api("/api/ranzenmesse/orders")).orders.length;

    async function startAction(name, tab = page) {
      await tab.getByRole("button", { name, exact: true }).click();
      return tab.locator("form").filter({ has: tab.getByRole("button", { name: "Aktion verbindlich speichern" }) });
    }
    async function save(form, tab = page) {
      await form.getByRole("button", { name: "Aktion verbindlich speichern" }).click();
      await expect(tab.getByRole("status")).toHaveText("Aktion gespeichert.");
    }
    const count = (order, key) => order.lines.reduce((sum, line) => sum + line[key], 0);
    const quantity = (form, line) => form.locator(`input[name="${line.lineId}"]`);

    await openOrder(paid);
    let form = await startAction("Zahlung bestätigen");
    await expect(form.getByText(paid.number, { exact: false })).toBeVisible();
    await form.getByLabel("Bonnummer oder Kassenreferenz (optional)").fill("TEST-BON-17");
    await save(form);
    let saved = await detail(paid.id);
    expect(saved.order.payment).toMatchObject({ cents: paid.totalCents, reference: "TEST-BON-17" });
    expect(saved.order.payment.actor).toBe(saved.history[0].actor);
    expect(count(saved.order, "issuedImmediate")).toBe(0);
    await page.getByText("Erfassung korrigieren", { exact: true }).click();
    form = await startAction("Zahlungserfassung korrigieren");
    await form.getByLabel("Grund der Korrektur").fill("TEST Bon gehört zu anderem Vorgang");
    await save(form);
    saved = await detail(paid.id);
    expect(saved.order.payment).toBeNull();
    expect(saved.history.map(item => item.action.kind)).toEqual(["correctPayment", "payment"]);
    expect(saved.history[0].before.payment.reference).toBe("TEST-BON-17");

    await openOrder(mixed);
    const stale = await context.newPage();
    await openOrder(mixed, stale);
    form = await startAction("Warenausgabe bestätigen");
    await quantity(form, mixed.lines[0]).fill("1");
    await save(form);
    await expect(page.getByText("Ware ausgegeben · Zahlungsabgleich offen", { exact: true })).toBeVisible();
    const outdated = await startAction("Warenausgabe bestätigen", stale);
    await quantity(outdated, mixed.lines[0]).fill("1");
    await outdated.getByRole("button", { name: "Aktion verbindlich speichern" }).click();
    await expect(stale.getByRole("region", { name: "Auftrag bearbeiten" }).getByRole("alert")).toContainText("inzwischen geändert");
    await expect(stale.getByText("Ware ausgegeben · Zahlungsabgleich offen", { exact: true })).toBeVisible();
    await stale.close();
    expect((await detail(mixed.id)).order.paidAt).toBeNull();

    await save(await startAction("Zahlung bestätigen"));
    expect(count((await detail(mixed.id)).order, "issuedImmediate")).toBe(1);
    form = await startAction("Abholware bereitlegen");
    await quantity(form, mixed.lines[0]).fill("1");
    await save(form);
    await expect(page.getByText("Abholbereit", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Abholware fehlt: 1 · Liegt bereit: 1", { exact: true })).toBeVisible();
    form = await startAction("Abholware bereitlegen");
    await quantity(form, mixed.lines[0]).fill("1");
    await quantity(form, mixed.lines[1]).fill("1");
    await save(form);
    await expect(page.getByText("Abholbereit", { exact: true })).toBeVisible();
    form = await startAction("Abholung bestätigen");
    await quantity(form, mixed.lines[0]).fill("1");
    await save(form);
    expect(count((await detail(mixed.id)).order, "issuedPickup")).toBe(1);
    form = await startAction("Abholung bestätigen");
    await quantity(form, mixed.lines[0]).fill("1");
    await quantity(form, mixed.lines[1]).fill("1");
    await save(form);
    await expect(page.getByText("Vollständig ausgegeben", { exact: true })).toBeVisible();

    await page.getByText("Erfassung korrigieren", { exact: true }).click();
    form = await startAction("Mengenerfassung korrigieren");
    await form.getByLabel("Abgeholt insgesamt").fill("1");
    await form.getByLabel("Grund der Korrektur").fill("TEST versehentlich erfasst");
    await save(form);
    saved = await detail(mixed.id);
    expect(saved.history[0].action.kind).toBe("correctQuantities");
    expect(saved.history[0].before.quantities[mixed.lines[0].lineId].issuedPickup).toBe(2);
    expect(saved.history[0].after.quantities[mixed.lines[0].lineId].issuedPickup).toBe(1);
    form = await startAction("Abholung bestätigen");
    await quantity(form, mixed.lines[0]).fill("1");
    await save(form);

    await page.reload();
    await expect(page.getByText("Vollständig ausgegeben", { exact: true })).toBeVisible({ timeout: 90000 });
    await expect(page.locator("article > p > strong").filter({ hasText: /^Zahlung bestätigt$/ })).toBeVisible();
    for (const title of ["Bestellschein drucken", "Nachdruck"]) {
      await page.getByRole("link", { name: title, exact: true }).click();
      await expect(page.getByRole("heading", { name: "Bestellschein Ranzenmesse" })).toBeVisible();
      await expect(page.getByText(/Zahlung bestätigt am/)).toBeVisible();
      await expect(page.getByText("Ausgabe bestätigt: 3 von 3", { exact: true })).toBeVisible();
      await expect(page.getByText("Nachdruck", { exact: true })).toHaveCount(title === "Nachdruck" ? 1 : 0);
      await page.getByRole("link", { name: "Zum Auftrag" }).click();
    }

    await openOrder(quick);
    await save(await startAction("Bezahlt und vollständig ausgehändigt"));
    saved = await detail(quick.id);
    expect(saved.order.payment.cents).toBe(quick.totalCents);
    expect(saved.order.lines[0].issuedImmediate).toBe(1);
    expect(saved.history.map(item => item.action.kind)).toEqual(["completeImmediate"]);
    await expect(page.getByText("Abholbereit", { exact: true })).toHaveCount(0);

    const patch = (data, request = page.request, origin = base) => request.patch(endpoint, { data, headers: { Origin: origin } });
    const issue = (revision, amount) => ({
      orderId: race.id, actionId: randomUUID(), revision,
      operation: { kind: "issue", selections: [{ lineId: race.lines[0].lineId, quantity: amount }] },
    });
    const first = issue(0, 1);
    const repeats = await Promise.all(Array.from({ length: 4 }, () => patch(first)));
    expect(repeats.map(response => response.status())).toEqual([200, 200, 200, 200]);
    const changed = await patch({ ...first, operation: issue(0, 2).operation });
    expect(changed.status()).toBe(409);
    expect((await changed.json()).error).toContain("Aktions-ID");
    const competitors = await Promise.all([patch(issue(1, 1)), patch(issue(1, 1))]);
    expect(competitors.map(response => response.status()).sort()).toEqual([200, 409]);
    expect((await patch(issue(2, 2))).status()).toBe(400);
    saved = await detail(race.id);
    expect(saved.history).toHaveLength(2);
    expect(saved.order.lines[0].issuedImmediate).toBe(2);
    const anonymous = await browser.newContext();
    expect((await patch(issue(2, 1), anonymous.request)).status()).toBe(401);
    expect((await anonymous.request.get(endpoint)).status()).toBe(401);
    expect((await patch(issue(2, 1), page.request, "https://example.invalid")).status()).toBe(403);
    await anonymous.close();

    await page.goto(base + managementPath);
    await page.getByLabel("Auftragsnummer oder Kundenname").fill(quick.customer.name);
    await page.getByLabel("Statusfilter").selectOption("complete");
    await page.getByRole("button", { name: "Aufträge suchen" }).click();
    await expect(page.getByRole("link", { name: quick.number, exact: true })).toBeVisible();
    await expect(page.locator('article h2 a[href*="?id="]')).toHaveCount(1);
    await page.getByLabel("Auftragsnummer oder Kundenname").fill(race.number);
    await page.getByLabel("Statusfilter").selectOption("unpaid");
    await page.getByRole("button", { name: "Aufträge suchen" }).click();
    await expect(page.getByRole("link", { name: race.number, exact: true })).toBeVisible();
    expect((await api("/api/ranzenmesse/orders")).orders).toHaveLength(orderCount);

    const tested = await Promise.all([paid, mixed, quick, race].map(order => detail(order.id)));
    const sampleLinks = samples.map(({ id, number }) => ({ id, number }));
    await writeFile(proofFile, JSON.stringify({ tested, samples: sampleLinks }, null, 2));
    console.log(JSON.stringify({ browserPassed: tested.map(item => item.order.number), samples: sampleLinks }));
  }
} finally {
  await browser.close();
}
