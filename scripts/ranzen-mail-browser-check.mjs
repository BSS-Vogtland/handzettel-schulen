import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { prepareDraft } from "../lib/ranzen/domain.ts";
import { connect, seed } from "./ranzen-orders-fixture.mjs";
import { previewSettings, safeEnvironment } from "./ranzen-preview.mjs";

const phase = process.argv[2] ?? "preview";
if (!["preview", "enqueue", "process", "sequence"].includes(phase)) throw Error("Unbekannte Testphase.");
const base = `http://127.0.0.1:${phase === "preview" ? 4337 : 4338}`;
const orders = "/api/ranzenmesse/orders";
const mail = orders + "/mail";
const cron = "/api/cron/ranzen-mail";
const proofPath = "tmp/ranzen-mail-queue-proof.json";
const api = await connect(base);
const browser = await chromium.launch({ chromiumSandbox: true });
const run = randomUUID().slice(0, 6);

try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base + "/admin/login?next=/admin/ranzen/auftraege");
  await page.getByRole("button", { name: "Nur notwendige", exact: true }).click({ timeout: 3000 }).catch(() => {});
  const { ADMIN_USER, ADMIN_PASSWORD } = await previewSettings();
  await page.locator("input[autocomplete=username]").fill(ADMIN_USER);
  await page.locator("input[autocomplete=current-password]").fill(ADMIN_PASSWORD);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(base + "/admin/ranzen/auftraege");

  const request = (path, method, data, client = ctx.request, origin = base) =>
    client.fetch(base + path, { method, data, headers: { Origin: origin } });
  const details = async id => (await api(orders + "?id=" + id)).order;
  const messages = async id => (await api(mail + "?id=" + id)).messages;
  const mailBody = (order, command, event = null, reason = "", kind = event?.kind ?? "pickup") =>
    ({ orderId: order.id, command, kind, eventId: event?.id ?? null, actionId: randomUUID(), reason });
  const command = async (order, action, event, reason) => {
    const response = await request(mail, "POST", mailBody(order, action, event, reason));
    expect(response.status(), await response.text()).toBe(200);
  };
  const body = (order, operation) => ({ orderId: order.id, revision: order.revision, actionId: randomUUID(), operation });
  const patch = async (order, operation) => {
    const response = await request(orders, "PATCH", body(order, operation));
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).order;
  };
  const quantities = (order, kind, quantity) => patch(order, { kind, selections: [{ lineId: order.lines[0].lineId, quantity }] });
  const select = name => page.getByRole("region", { name, exact: true });
  async function open(order) {
    await page.goto(base + "/admin/ranzen/auftraege?id=" + order.id);
    await expect(page.getByRole("heading", { name: order.number, exact: true })).toBeVisible({ timeout: 90000 });
  }
  async function setup() {
    const current = await api("/api/admin/ranzen/catalog");
    if (["enqueue", "sequence"].includes(phase) && current.data.products.length === 0)
      await api("/api/admin/ranzen/import", { revision: current.revision, preview: false, bundled: true });
    const { products } = await seed(base);
    const { data: catalog } = await api("/api/admin/ranzen/catalog");
    const imports = catalog.products.filter(product => product.source?.key.startsWith("ranzen-csv-v1:"));
    expect(imports).toHaveLength(118);
    expect(imports.every(product => !product.active && !product.sourceReviewed && product.priceCents === null)).toBeTruthy();
    const set = products.find(product => product.kind === "set");
    return async function create(label, quantity, immediate, prefix = "ranzen") {
      const id = randomUUID();
      const lineId = randomUUID();
      const draft = prepareDraft({ id, revision: 0, title: "TEST Mail", lines: [
        { lineId, productId: set.id, quantity, parentLineId: null },
      ] }, catalog, null);
      const input = {
        completionId: id, draft, customer: { name: `TEST ${label} ${run}`, email: `${prefix}+${id}@example.invalid` },
        fulfillment: [{ lineId, immediate }],
      };
      const { token } = await api(orders, input);
      return (await api(orders, { ...input, confirmed: token })).order;
    };
  }
  const { RANZEN_MAIL_CRON_SECRET } = await safeEnvironment();
  const processQueue = async () => {
    const response = await ctx.request.get(base + cron, { headers: { Authorization: `Bearer ${RANZEN_MAIL_CRON_SECRET}` } });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(base + cron)).status()).toBe(401);
  expect((await anonymous.request.get(base + mail + "?id=" + randomUUID())).status()).toBe(401);
  const unauthorized = { orderId: randomUUID(), command: "notify", kind: "pickup", eventId: null, actionId: randomUUID(), reason: "" };
  expect((await request(mail, "POST", unauthorized, anonymous.request)).status()).toBe(401);
  expect((await request(mail, "POST", unauthorized, ctx.request, "https://example.invalid")).status()).toBe(403);
  await anonymous.close();

  if (phase === "preview") {
    const alreadyPaid = (await api(orders)).orders.find(order => order.number === "RZ-00000114");
    if (alreadyPaid) expect(await messages(alreadyPaid.id)).toHaveLength(0);
    const create = await setup();
    let mixed = await create("Mail gemischte Übergabe", 3, 1);
    let quick = await create("Mail Sofortmitnahme", 1, 1);
    expect(await messages(mixed.id)).toHaveLength(0);
    mixed = await quantities(mixed, "issue", 1);
    mixed = await quantities(mixed, "ready", 1);
    expect((await request(mail, "POST", mailBody(mixed, "notify"))).status()).toBe(409);
    mixed = await quantities(mixed, "ready", 1);
    mixed = await quantities(mixed, "pickup", 1);
    await open(mixed);
    await expect(select("Bestellbestätigung").getByText("Vorgesehen nach bestätigter Zahlung.")).toBeVisible();
    await expect(select("Abholbenachrichtigung").getByRole("button", { name: "Kunden benachrichtigen" })).toHaveCount(0);
    await page.getByRole("button", { name: "Zahlung bestätigen", exact: true }).click();
    await page.getByRole("region", { name: "Auftrag bearbeiten" }).getByRole("button", { name: "Aktion verbindlich speichern" }).click();
    await expect(select("Bestellbestätigung").getByText("Vorschau – nicht versandt")).toBeVisible();
    await select("Abholbenachrichtigung").getByRole("button", { name: "Kunden benachrichtigen" }).click();
    await expect(select("Abholbenachrichtigung").getByText("Vorschau – nicht versandt")).toBeVisible();
    for (const kind of ["Bestellbestätigung", "Abholbenachrichtigung"]) {
      const section = select(kind);
      await section.getByText("Vollständige Mailvorschau").click();
      await expect(section.frameLocator("iframe").getByRole("heading")).toContainText(mixed.number);
      await expect(section.frameLocator("iframe").getByRole("img", { name: "BSS Vogtland" })).toBeVisible();
      await section.getByText("Textfassung", { exact: true }).click();
      await expect(section.locator("pre")).toContainText(mixed.number);
    }
    const pickup = (await messages(mixed.id)).find(item => item.kind === "pickup");
    expect(pickup.content.text).toContain("1 × TEST Ranzenset");
    expect(pickup.content.text).not.toMatch(/[23] × TEST Ranzenset/);
    const receipt = (await messages(mixed.id)).find(item => item.kind === "confirmation");
    expect(receipt.content.text).toContain("2 × TEST Ranzenset");
    expect(receipt.content.text).toContain("749,85");
    expect(receipt.content.text).toContain("Im Set enthalten");
    const notify = mailBody(mixed, "notify");
    expect((await Promise.all([request(mail, "POST", notify), request(mail, "POST", notify)])).map(r => r.status())).toEqual([200, 200]);
    expect(await messages(mixed.id)).toHaveLength(2);
    const combined = body(quick, { kind: "completeImmediate", reference: "" });
    expect((await Promise.all(Array.from({ length: 4 }, () => request(orders, "PATCH", combined)))).map(r => r.status())).toEqual([200, 200, 200, 200]);
    quick = await details(quick.id);
    const quickMessages = await messages(quick.id);
    expect(quickMessages).toHaveLength(1);
    expect(quickMessages[0].content.text).not.toMatch(/zur Abholung|abholbereit/i);
    expect((await request(mail, "POST", mailBody(quick, "notify"))).status()).toBe(409);
    expect(await processQueue()).toEqual({ mode: "preview", outcomes: [] });
    expect((await messages(mixed.id)).every(item => item.status === "preview" && item.attempts === 0)).toBeTruthy();
    console.log(JSON.stringify({ preview: [mixed, quick].map(({ id, number }) => ({ id, number })), externalMail: false }));
  }

  if (phase === "enqueue") {
    const create = await setup();
    let partial = await create("Mail Testadapter Teilbereit", 2, 0);
    partial = await patch(partial, { kind: "payment", reference: "" });
    partial = await quantities(partial, "ready", 1);
    await open(partial);
    await expect(select("Abholbenachrichtigung").getByText(/vollständiger Bereitstellung/)).toBeVisible();
    await expect(select("Abholbenachrichtigung").getByRole("button", { name: "Kunden benachrichtigen" })).toHaveCount(0);
    expect((await request(mail, "POST", mailBody(partial, "notify"))).status()).toBe(409);

    let corrected = await create("Mail Testadapter Korrektur", 1, 0);
    corrected = await quantities(corrected, "ready", 1);
    corrected = await patch(corrected, { kind: "payment", reference: "" });
    await command(corrected, "notify");
    expect((await messages(corrected.id)).every(item => item.status === "queued")).toBeTruthy();
    corrected = await patch(corrected, { kind: "correctPayment", reason: "TEST Zahlungsabgleich korrigiert" });
    expect((await messages(corrected.id)).map(item => item.status)).toEqual(["held", "held"]);
    let failed = await create("Mail Testadapter Ablehnung", 1, 1, "ranzen-fail");
    failed = await patch(failed, { kind: "payment", reference: "" });
    let unknown = await create("Mail Testadapter Timeout", 1, 1, "ranzen-unknown");
    unknown = await patch(unknown, { kind: "payment", reference: "" });
    const pending = { partial, corrected, failed, unknown };
    const before = await Promise.all(Object.values(pending).map(order => messages(order.id)));
    expect(before.flat().filter(item => item.status === "queued")).toHaveLength(3);
    await writeFile(proofPath, JSON.stringify({ pending, before }, null, 2));
    console.log(JSON.stringify({ written: Object.values(pending).map(order => order.number), queued: 3, held: 2 }));
  }

  if (phase === "process") {
    const { pending, before } = JSON.parse(await readFile(proofPath, "utf8"));
    expect(await Promise.all(Object.values(pending).map(order => messages(order.id)))).toEqual(before);
    await Promise.all([processQueue(), processQueue()]);
    const first = async order => (await messages(order.id))[0];
    const failed = await first(pending.failed);
    const unknown = await first(pending.unknown);
    const delivered = await first(pending.partial);
    expect(failed).toMatchObject({ status: "failed", attempts: 1 });
    expect(unknown).toMatchObject({ status: "unknown", attempts: 1 });
    expect(delivered).toMatchObject({ status: "handed", attempts: 1 });
    expect((await messages(pending.corrected.id)).every(item => item.status === "held" && item.attempts === 0)).toBeTruthy();
    expect((await request(mail, "POST", mailBody(pending.unknown, "retry", unknown))).status()).toBe(409);
    await open(pending.failed);
    await expect(select("Bestellbestätigung").getByText("Fehlgeschlagen", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Fehlgeschlagene Sendung wiederholen" }).click();
    await select("Bestellbestätigung").getByRole("button", { name: "Aktion verbindlich speichern" }).click();
    await expect(select("Bestellbestätigung").getByText("Wartet auf Versand", { exact: true })).toBeVisible();
    await processQueue();
    expect(await first(pending.failed)).toMatchObject({ id: failed.id, status: "handed", attempts: 2 });
    await open(pending.unknown);
    await expect(select("Bestellbestätigung").getByText("Versandstatus unklar", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Annahme nach Prüfung dokumentieren" }).click();
    await page.getByLabel("Grund beziehungsweise Prüfergebnis").fill("TEST Annahme im Testadapter geklärt");
    await select("Bestellbestätigung").getByRole("button", { name: "Aktion verbindlich speichern" }).click();
    await expect(select("Bestellbestätigung").getByText("An Versanddienst übergeben", { exact: true })).toBeVisible();
    const resolved = await first(pending.unknown);
    expect(resolved.history.at(-1)).toMatchObject({ action: "resolveHanded", reason: "TEST Annahme im Testadapter geklärt" });
    const resend = mailBody(pending.partial, "resend", delivered, "TEST gewollte neue Zusendung");
    for (const response of await Promise.all([request(mail, "POST", resend), request(mail, "POST", resend)])) expect(response.status()).toBe(200);
    const resent = await messages(pending.partial.id);
    expect(resent).toHaveLength(2);
    expect(resent.find(item => !item.original)).toMatchObject({ status: "queued", attempts: 0 });
    await patch(pending.partial, { kind: "correctPayment", reason: "TEST bereits übergebene Nachricht bleibt historisch" });
    expect((await messages(pending.partial.id)).find(item => item.original).status).toBe("handed");
    expect((await messages(pending.partial.id)).find(item => !item.original).status).toBe("held");
    console.log(JSON.stringify({ restartVerified: true, attempts: { handed: 1, failedThenHanded: 2, unknown: 1, held: 0 }, externalMail: false }));
  }

  if (phase === "sequence") {
    const create = await setup();
    async function queueBoth(label, prefix) {
      let order = await create(label, 1, 0, prefix);
      order = await quantities(order, "ready", 1);
      order = await patch(order, { kind: "payment", reference: "" });
      await command(order, "notify");
      return order;
    }
    async function pair(order) {
      const all = await messages(order.id);
      return {
        confirmation: all.find(message => message.kind === "confirmation"),
        pickup: all.find(message => message.kind === "pickup"),
      };
    }
    async function worker() {
      const result = await processQueue();
      expect(result.mode).toBe("test");
      expect(result.outcomes).not.toContain("deferred");
    }
    const ordinary = await queueBoth("Mail Reihenfolge", "ranzen");
    const failed = await queueBoth("Mail Reihenfolge Ablehnung", "ranzen-fail");
    const unknown = await queueBoth("Mail Reihenfolge Unklar", "ranzen-unknown");
    await Promise.all([worker(), worker()]);
    await worker();
    const good = await pair(ordinary);
    expect(good.confirmation).toMatchObject({ status: "handed", attempts: 1 });
    expect(good.pickup).toMatchObject({ status: "handed", attempts: 1 });
    const handed = good.confirmation.history.find(entry => entry.action === "handed");
    expect(Date.parse(good.pickup.last_attempt_at)).toBeGreaterThanOrEqual(Date.parse(handed.at));
    const rejected = await pair(failed);
    const ambiguous = await pair(unknown);
    expect(rejected.confirmation).toMatchObject({ status: "failed", attempts: 1 });
    expect(ambiguous.confirmation).toMatchObject({ status: "unknown", attempts: 1 });
    for (const item of [rejected, ambiguous]) expect(item.pickup).toMatchObject({ status: "queued", attempts: 0 });
    await command(failed, "retry", rejected.confirmation, "TEST eindeutige Ablehnung");
    await command(unknown, "resolveHanded", ambiguous.confirmation, "TEST bestätigte Annahme");
    await worker();
    await worker();
    expect((await pair(failed)).confirmation).toMatchObject({ status: "handed", attempts: 2 });
    for (const item of [await pair(failed), await pair(unknown)]) expect(item.pickup.attempts).toBe(1);
    console.log(JSON.stringify({ sequenceVerified: [ordinary.number, failed.number, unknown.number], externalMail: false }));
  }
} finally {
  await browser.close();
}
