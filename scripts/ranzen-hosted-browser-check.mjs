import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import sharp from "sharp";

const base = new URL(process.argv[2]);
if (base.protocol !== "https:" || !base.hostname.endsWith(".vercel.app") || base.pathname !== "/")
  throw Error("Eine verifizierte HTTPS-Preview-Adresse wird benötigt.");
const origin = base.origin;
const login = JSON.parse(await readFile(".ranzen-preview/hosted-test-login.json", "utf8"));
const { cron } = JSON.parse(await readFile(".ranzen-preview/hosted-test-secrets.json", "utf8"));
const proof = "tmp/ranzen-hosted-proof.json";
const opts = { viewport: { width: 1180, height: 820 } };
const browser = await chromium.launch({ chromiumSandbox: true });
const orders = "/api/ranzenmesse/orders";
const mail = orders + "/mail";
const adminCatalog = "/api/admin/ranzen/catalog";
const orderPage = "/admin/ranzen/auftraege";

async function openContext() {
  const context = await browser.newContext(opts);
  if (process.env.RANZEN_VERCEL_BYPASS) {
    const response = await context.request.get(origin + "/admin/login", { maxRedirects: 0, headers: {
      "x-vercel-protection-bypass": process.env.RANZEN_VERCEL_BYPASS,
      "x-vercel-set-bypass-cookie": "true",
    } });
    expect([200, 302, 303, 307]).toContain(response.status());
  }
  return context;
}
async function openSession() {
  const context = await openContext();
  const page = await context.newPage();
  await page.goto(origin + "/admin/login?next=/admin/ranzen");
  await page.getByRole("button", { name: "Nur notwendige", exact: true }).click({ timeout: 2500 }).catch(() => {});
  await page.locator("input[autocomplete=username]").fill(login.username);
  await page.locator("input[autocomplete=current-password]").fill(login.password);
  await page.locator("button[type=submit]").click();
  await expect(page.getByText(/GEHOSTETE TESTUMGEBUNG/)).toBeVisible({ timeout: 60000 });
  return page;
}

const request = (page, path, method = "GET", data) => page.request.fetch(origin + path, { method, data, headers: { Origin: origin } });
async function json(page, path, method, data) {
  const reply = await request(page, path, method, data);
  expect(reply.status(), `${method ?? "GET"} ${path}`).toBe(200);
  return reply.json();
}
const details = (page, id) => json(page, orders + "?id=" + id);
const messages = (page, id) => json(page, mail + "?id=" + id);

try {
  const anon = await openContext();
  for (const path of [adminCatalog, orders, mail + "?id=" + randomUUID(), "/api/cron/ranzen-mail"]) {
    expect((await anon.request.get(origin + path)).status(), path).toBe(401);
  }
  expect((await anon.request.get(origin + "/shop", { maxRedirects: 0 })).status()).toBe(404);
  const cronReply = await anon.request.get(origin + "/api/cron/ranzen-mail", { headers: { Authorization: `Bearer ${cron}` } });
  expect(cronReply.status()).toBe(200);
  expect(await cronReply.json()).toEqual({ mode: "preview", outcomes: [] });
  await anon.close();

  if (process.argv.includes("--verify-redeploy")) {
    const page = await openSession();
    const before = JSON.parse(await readFile(proof, "utf8"));
    expect(origin).not.toBe(before.origin);
    for (const item of before.orders) expect(await details(page, item.order.id)).toEqual(item);
    expect(await messages(page, before.orders[0].order.id)).toEqual(before.mail);
    await page.goto(origin + orderPage + "?id=" + before.orders[0].order.id);
    await expect(page.getByText("Vollständig ausgegeben", { exact: true })).toBeVisible();
    console.log(JSON.stringify({ redeployVerified: origin, number: before.orders[0].order.number }));
  } else {
    const pages = await Promise.all(Array.from({ length: 4 }, openSession));
    const [first, second] = pages;
    let catalog = await json(first, adminCatalog);
    expect(catalog.data.products.every(product => !product.active || product.sku.startsWith("TEST-HOSTED-"))).toBeTruthy();
    const mutate = async operation => { catalog = await json(first, adminCatalog, "POST", { revision: catalog.revision, operation }); };
    const image = await sharp({ create: { width: 192, height: 192, channels: 3, background: "#245b89" } }).png().toBuffer();
    const upload = await first.request.post(origin + "/api/admin/ranzen/images", {
      headers: { Origin: origin }, multipart: { image: { name: "TEST-hosted.png", mimeType: "image/png", buffer: image } },
    });
    expect(upload.status()).toBe(200);
    const { url: imageUrl } = await upload.json();
    const imageResponse = await request(second, imageUrl);
    expect(imageResponse.headers()["content-type"]).toContain("image/webp");
    const tag = randomUUID().slice(0, 6);
    const brand = { id: randomUUID(), name: `TEST HTTPS ${tag}`, active: true };
    const model = { id: randomUUID(), name: "TEST Modell", brandId: brand.id, active: true };
    const design = `TEST Sterne ${tag}`;
    const accessoryName = `TEST Sporttasche ${tag}`;
    await mutate({ kind: "brand", value: brand });
    await mutate({ kind: "model", value: model });
    for (const kind of ["set", "accessory"]) {
      const set = kind === "set";
      const value = { id: randomUUID(), kind, brandId: brand.id, modelId: set ? model.id : null,
        name: set ? "TEST Ranzenset" : accessoryName, design: set ? design : "", sku: `TEST-HOSTED-${tag}-${kind}`,
        description: "Synthetisch", imageUrl: set ? imageUrl : "", priceEuro: set ? "249,95" : "39,95",
        contents: set ? ["TEST Ranzen", "TEST Federtasche"] : [], contentsConfirmed: set,
        availabilityConfirmed: true, sourceReviewed: false, reviewNote: "", active: true,
        compatibleModelIds: set ? [] : [model.id], compatibleVariantIds: [] };
      await mutate({ kind: "product", value });
    }
    const submitted = [];
    const ids = await Promise.all(pages.map(async (page, index) => {
      await page.goto(origin + "/ranzenmesse");
      await page.getByRole("combobox", { name: "Marke", exact: true }).selectOption({ label: brand.name });
      await page.getByRole("button", { name: `Design wählen: ${design}`, exact: true }).click();
      const productImage = page.locator(`img[src="${imageUrl}"]`).first();
      await expect(productImage).toHaveJSProperty("complete", true);
      expect(await productImage.evaluate(element => element.naturalWidth)).toBeGreaterThan(0);
      await page.getByRole("button", { name: "Set in den Warenkorb" }).click();
      for (let count = 0; count <= index; count++) await page.getByRole("button", { name: "Menge erhöhen" }).first().click();
      await page.getByRole("button", { name: `Zubehör hinzufügen: ${accessoryName}` }).click();
      await page.getByRole("link", { name: "Kundenauftrag abschließen" }).click();
      await page.getByLabel("Kundenname", { exact: true }).fill(`TEST Tablet ${index + 1} ${tag}`);
      await page.getByLabel("E-Mail-Adresse", { exact: true }).fill(`ranzen-${index + 1}-${tag}@example.invalid`);
      await page.getByRole("spinbutton").first().fill("1");
      await page.getByRole("button", { name: "Zusammenstellung prüfen" }).click();
      page.on("request", seen => {
        if (seen.url() === origin + orders && seen.method() === "POST" && seen.postDataJSON().confirmed) submitted[index] = seen.postDataJSON();
      });
      await page.getByRole("button", { name: "Angaben bestätigen und Auftrag speichern" }).click();
      await expect(page).toHaveURL(/\/admin\/ranzen\/auftraege\?id=/, { timeout: 60000 });
      return new URL(page.url()).searchParams.get("id");
    }));
    expect(new Set(ids).size).toBe(4);
    const saved = await Promise.all(ids.map(id => details(second, id)));
    expect(new Set(saved.map(item => item.order.number)).size).toBe(4);
    expect(saved.map(item => item.order.lines[0].quantity)).toEqual([2, 3, 4, 5]);
    for (const reply of await Promise.all(pages.map(page => json(page, orders, "POST", submitted[0]))))
      expect(reply.order.id).toBe(ids[0]);

    await second.goto(origin + orderPage + "?id=" + ids[0]);
    const order = saved[0].order;
    await expect(second.getByRole("heading", { name: order.number, exact: true })).toBeVisible();
    for (const title of ["Bestellschein drucken", "Nachdruck"]) {
      await second.getByRole("link", { name: title, exact: true }).click();
      await expect(second.getByRole("heading", { name: "Bestellschein Ranzenmesse" })).toBeVisible();
      await expect(second.getByText(order.number, { exact: true })).toBeVisible();
      const visitor = await openContext();
      const response = await visitor.request.get(second.url(), { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers().location).toContain("/admin/login");
      await visitor.close();
      await second.getByRole("link", { name: "Zum Auftrag" }).click();
    }
    const change = (revision, operation) => ({ orderId: order.id, actionId: randomUUID(), revision, operation });
    const pay = change(0, { kind: "payment", reference: "TEST HTTPS" });
    const competition = change(0, { kind: "issue", selections: [{ lineId: order.lines[0].lineId, quantity: 1 }] });
    const outcomes = await Promise.all([request(second, orders, "PATCH", pay), request(pages[2], orders, "PATCH", competition)]);
    expect(outcomes.map(response => response.status()).sort()).toEqual([200, 409]);
    const current = await details(second, order.id);
    if (!current.order.paidAt) await json(second, orders, "PATCH", change(current.order.revision, pay.operation));
    else await json(second, orders, "PATCH", change(current.order.revision, competition.operation));
    for (const label of ["Abholware bereitlegen", "Abholung bestätigen"]) {
      await second.reload();
      await second.getByRole("button", { name: label, exact: true }).click();
      const form = second.getByRole("region", { name: "Auftrag bearbeiten" }).locator("form");
      for (const input of await form.getByRole("spinbutton").all()) await input.fill("1");
      if (label === "Abholung bestätigen") {
        const notify = { orderId: order.id, kind: "pickup", command: "notify", eventId: null, actionId: randomUUID(), reason: "" };
        await second.getByRole("button", { name: "Kunden benachrichtigen" }).click();
        await expect(second.getByText("Abholvorschau angelegt.")).toBeVisible();
        await Promise.all(pages.map(page => json(page, mail, "POST", notify)));
        for (const region of ["Bestellbestätigung", "Abholbenachrichtigung"]) {
          const block = second.getByRole("region", { name: region, exact: true });
          await expect(block.getByText("Vorschau – nicht versandt")).toBeVisible();
          await block.getByText("Vollständige Mailvorschau").click();
          await expect(block.frameLocator("iframe").getByRole("heading")).toContainText(order.number);
        }
      }
      await form.getByRole("button", { name: "Aktion verbindlich speichern" }).click();
      await expect(second.getByRole("region", { name: "Auftrag bearbeiten" }).getByRole("status")).toHaveText("Aktion gespeichert.");
    }
    const latest = await Promise.all(ids.map(id => details(second, id)));
    expect(latest[0].order.lines.map(line => line.issuedImmediate + line.issuedPickup)).toEqual([2, 1]);
    const delivery = await messages(second, order.id);
    expect(delivery.mode).toBe("preview");
    expect(delivery.messages).toHaveLength(2);
    expect(delivery.messages.every(event => event.status !== "handed" && event.attempts === 0)).toBeTruthy();
    const fresh = await openSession();
    expect(await details(fresh, order.id)).toEqual(latest[0]);
    await writeFile(proof, JSON.stringify({ origin, orders: latest, mail: delivery }, null, 2));
    console.log(JSON.stringify({ origin, orders: latest.map(({ order }) => ({ id: order.id, number: order.number })), attempts: 0 }));
  }
} finally {
  await browser.close();
}
