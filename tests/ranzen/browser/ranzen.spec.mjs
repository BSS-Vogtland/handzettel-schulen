import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";
import { previewSettings } from "../../../scripts/ranzen-preview.mjs";
const base=process.env.RANZEN_E2E_BASE || "http://127.0.0.1:4338";
if (!/^http:\/\/(localhost|127\.0\.0\.1):4338$/.test(base)) throw new Error("Tests sind nur auf dem isolierten lokalen Port 4338 erlaubt.");
let auth;
async function login(page,next="/admin/ranzen") {
  console.log("Browser: geschützte Seite öffnen");
  await page.goto(base+next);
  const necessary = page.getByRole("button", { name: "Nur notwendige", exact: true });
  await necessary.waitFor({ state: "visible", timeout: 5000 }).then(() => necessary.click()).catch(() => {});
  await page.locator('input[autocomplete="username"]').fill(auth.ADMIN_USER);
  await page.locator('input[autocomplete="current-password"]').fill(auth.ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(base+next);
  if (next === "/admin/ranzen") await expect(page.getByRole("button", { name: "Marken & Modelle", exact: true })).toBeEnabled({ timeout: 90000 });
  console.log("Browser: Anmeldung und Katalog bereit");
}
async function api(page,path,body,origin=base) {
  const response=body===undefined?await page.request.get(base+path):await page.request.post(base+path,{data:body,headers:{Origin:origin}});
  return {status:response.status(),body:await response.json()};
}
async function catalog(page) {const r=await api(page,"/api/admin/ranzen/catalog");expect(r.status).toBe(200);return r.body;}
async function mutation(page,operation) {
  const record=await catalog(page);
  const result=await api(page,"/api/admin/ranzen/catalog",{revision:record.revision,operation});
  expect(result.status,JSON.stringify(result.body)).toBe(200);return result.body;
}
async function layout(page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  const small=await page.locator('main button, main input:not([type=checkbox]), main select').evaluateAll(elements=>elements.filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height<55).map(e=>e.textContent||e.getAttribute("aria-label")));
  expect(small).toEqual([]);
}
test.beforeAll(async()=>{auth=await previewSettings();await mkdir("tmp/ranzen-browser",{recursive:true});});
test("Verwaltung, Tablet-Auswahl, Wiederherstellung und vier getrennte Entwürfe",async({browser,page})=>{
  test.setTimeout(300000);
  const forbidden=[],external=[];
  await page.context().route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.protocol.startsWith("http")&&u.origin!==base){external.push(u.origin);return route.abort();}
    if(/\/api\/.*(?:checkout|invoice|payment|send-mail|send-email)/i.test(u.pathname)){forbidden.push(u.pathname);return route.abort();}
    return route.continue();
  });
  console.log("Browser: unberechtigte API-Zugriffe prüfen");
  // All API checks use real sessions created by the existing login, never forged auth.
  for(const route of ["/api/admin/ranzen/catalog","/api/ranzenmesse/catalog","/api/ranzenmesse/drafts"]) {
    const response=await page.request.get(base+route,{maxRedirects:0,timeout:15000});expect([401,403]).toContain(response.status()); console.log("Browser: anonyme API abgewiesen",route);
  }
  await login(page);
  await expect(page.getByRole("heading",{name:"Ranzensortiment verwalten"})).toBeVisible();
  const run=randomUUID().slice(0,8),brandName="TEST Marke "+run,modelName="TEST Modell "+run;
  await page.getByRole("button",{name:"Marken & Modelle",exact:true}).click();
  await page.getByRole("button",{name:"Marken verwalten",exact:true}).click();
  await page.getByLabel("Markenname",{exact:true}).fill(brandName);
  await page.getByLabel("Marke aktiv",{exact:true}).check();
  await page.getByRole("button",{name:"Marke speichern",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Änderung gespeichert");
  await page.getByRole("button",{name:"Neues Modell",exact:true}).click();
  await page.getByRole("combobox",{name:"Marke des Modells",exact:true}).selectOption({label:brandName});
  await page.getByLabel("Modellname",{exact:true}).fill(modelName);
  await page.getByLabel("Modell aktiv",{exact:true}).check();
  await page.getByRole("button",{name:"Modell speichern",exact:true}).click();
  await expect(page.getByRole("button",{name:"Zur Modellübersicht",exact:true})).toBeVisible();
  console.log("Browser: Marke und Modell angelegt");
  await page.getByRole("button",{name:"Artikel & Designs",exact:true}).click();
  await page.getByRole("button",{name:"Neues Ranzenset / Design",exact:true}).click();
  const form=page.getByRole("region",{name:"Artikel bearbeiten"});
  await form.getByRole("combobox",{name:"Marke",exact:true}).selectOption({label:brandName});
  await form.getByRole("combobox",{name:"Modell",exact:true}).selectOption({label:modelName});
  await form.getByLabel("Artikelbezeichnung",{exact:true}).fill("TEST vollständiges Set "+run);
  await form.getByLabel("Design / Motiv",{exact:true}).fill("TEST Sterne "+run);
  await form.getByLabel("Artikelnummer / SKU",{exact:true}).fill("TEST-SET-"+run);
  await form.getByLabel("Verkaufspreis in Euro",{exact:true}).fill("249,95");
  await form.getByLabel("Beschreibung",{exact:true}).fill("Synthetischer Testartikel in getrenntem Testbestand.");
  await form.getByLabel("Enthaltene Setbestandteile – eine Zeile je Bestandteil",{exact:true}).fill("Ranzen\nKleiner Sportbeutel\nFedertasche\nSchlampermappe\nEnthaltenes Patch");
  await form.getByLabel("Tatsächlicher Setinhalt ist fachlich bestätigt",{exact:true}).check();
  await form.getByLabel("Aktuelle Lieferbarkeit ist bestätigt",{exact:true}).check();
  await form.getByLabel("Dieses Design / diesen Zubehörartikel aktivieren",{exact:true}).check();
  const png=await sharp({create:{width:320,height:320,channels:3,background:"#245b89"}}).png().toBuffer();
  await form.getByLabel("Produktbild hochladen",{exact:true}).setInputFiles({name:"test-fixture.png",mimeType:"image/png",buffer:png});
  await expect(form.getByLabel("Bild-URL (HTTPS oder hochgeladenes Bild)",{exact:true})).toHaveValue(/\/api\/ranzenmesse\/images\//);
  await form.getByRole("button",{name:"Artikel speichern",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Änderung gespeichert");
  let record=await catalog(page),set=record.data.products.find(p=>p.sku==="TEST-SET-"+run);
  expect(set.priceCents).toBe(24995);expect(set.contents).toHaveLength(5);
  const image=await page.request.get(base+set.imageUrl);expect(image.status()).toBe(200);expect(image.headers()["content-type"]).toContain("image/webp");
  await form.getByRole("button",{name:"Editor schließen",exact:true}).click();
  await page.locator('[data-product-id="'+set.id+'"]').getByRole("button",{name:"Als Vorlage duplizieren",exact:true}).click();
  await expect(form.getByLabel("Artikelnummer / SKU",{exact:true})).toHaveValue("");
  await form.getByLabel("Artikelnummer / SKU",{exact:true}).fill("test-set-"+run);
  await form.getByRole("button",{name:"Artikel speichern",exact:true}).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Artikelnummer");
  await form.getByLabel("Artikelnummer / SKU",{exact:true}).fill("TEST-SECOND-"+run);
  await form.getByLabel("Design / Motiv",{exact:true}).fill("TEST Planeten "+run);
  await form.getByLabel("Aktuelle Lieferbarkeit ist bestätigt",{exact:true}).check();
  await form.getByLabel("Dieses Design / diesen Zubehörartikel aktivieren",{exact:true}).check();
  await form.getByRole("button",{name:"Artikel speichern",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Änderung gespeichert");
  await form.getByRole("button",{name:"Editor schließen",exact:true}).click();
  await page.getByRole("button",{name:"Neues Zubehör",exact:true}).click();
  await form.getByRole("combobox",{name:"Marke",exact:true}).selectOption({label:brandName});
  await form.getByLabel("Artikelbezeichnung",{exact:true}).fill("TEST große Sporttasche "+run);
  await form.getByLabel("Artikelnummer / SKU",{exact:true}).fill("TEST-ACC-"+run);
  await form.getByLabel("Verkaufspreis in Euro",{exact:true}).fill("39,95");
  await form.getByLabel("Alle Designs von "+brandName+" · "+modelName,{exact:true}).check();
  await form.getByLabel("Aktuelle Lieferbarkeit ist bestätigt",{exact:true}).check();
  await form.getByLabel("Dieses Design / diesen Zubehörartikel aktivieren",{exact:true}).check();
  await form.getByRole("button",{name:"Artikel speichern",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("Änderung gespeichert");
  record=await catalog(page);
  expect((await api(page,"/api/admin/ranzen/catalog",{revision:record.revision,operation:{kind:"active",entity:"product",id:set.id,active:false}},"https://untrusted.example")).status).toBe(403);
  // SKU/availability validation is enforced server-side, not just in the UI.
  const {source,priceCents,...value}=set;
  void source;void priceCents;
  for(const name of ["School Mood","Zuckertüte"]) {
    const rejected=await api(page,"/api/admin/ranzen/catalog",{revision:record.revision,operation:{kind:"product",value:{...value,id:randomUUID(),name,sku:name,priceEuro:"1,00"}}});
    expect(rejected.status).toBe(400);
  }
  await page.getByLabel("Artikel suchen", { exact: true }).fill(run);
  console.log("Browser: Artikel, Kopie und Zubehör gepflegt");
  await page.screenshot({path:"tmp/ranzen-browser/admin-landscape.png",fullPage:true});
  await page.goto(base+"/ranzenmesse");
  await page.getByRole("combobox",{name:"Marke",exact:true}).selectOption({label:brandName});
  await page.getByRole("button",{name:"Design wählen: TEST Sterne "+run,exact:true}).click();
  await page.getByRole("button",{name:"Set in den Warenkorb",exact:true}).click();
  await page.getByRole("button",{name:"Zubehör hinzufügen: TEST große Sporttasche "+run,exact:true}).click();
  await page.getByRole("complementary",{name:"Ranzen-Warenkorb"}).getByRole("button",{name:"Menge erhöhen",exact:true}).first().click();
  await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  await page.getByLabel("Interne Entwurfsbezeichnung",{exact:true}).fill("TEST Tablet 1 "+run);
  await page.reload();
  await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  await page.getByRole("button",{name:"Entwurf speichern",exact:true}).click();
  await expect(page.getByRole("status").filter({ hasText: "Entwurf zentral gespeichert." })).toContainText("Entwurf zentral gespeichert");
  await page.reload();await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  await page.getByRole("combobox",{name:"Marke",exact:true}).selectOption({label:brandName});
  await layout(page);await page.screenshot({path:"tmp/ranzen-browser/tablet-landscape.png",fullPage:true});
  await page.setViewportSize({width:768,height:1024});await layout(page);
  await page.screenshot({path:"tmp/ranzen-browser/tablet-portrait.png",fullPage:true});
  const first=await page.evaluate(()=>{const w=localStorage.getItem("handzettel_ranzen_workspace_v1");return {w,cache:JSON.parse(localStorage.getItem("handzettel_ranzen_cart_v1:"+w))};});
  const contexts=[];
  for(let i=2;i<=4;i++){
    const context=await browser.newContext({viewport:{width:1024,height:768}});
    contexts.push(context);const tablet=await context.newPage();await login(tablet,"/ranzenmesse");
    await tablet.getByRole("button",{name:"Design wählen: TEST Sterne "+run,exact:true}).click();
    await tablet.getByRole("button",{name:"Set in den Warenkorb",exact:true}).click();
    await tablet.getByLabel("Interne Entwurfsbezeichnung",{exact:true}).fill("TEST Tablet "+i+" "+run);
    await tablet.getByRole("button",{name:"Entwurf speichern",exact:true}).click();
    await expect(tablet.getByRole("status").filter({ hasText: "Entwurf zentral gespeichert." })).toContainText("Entwurf zentral gespeichert");
    const workspace=await tablet.evaluate(()=>localStorage.getItem("handzettel_ranzen_workspace_v1"));
    expect(workspace).not.toBe(first.w);
    const drafts=await tablet.request.get(base+"/api/ranzenmesse/drafts",{headers:{"X-Ranzen-Workspace":workspace}});
    const data=await drafts.json();expect(data.drafts).toHaveLength(1);expect(data.drafts[0].id).not.toBe(first.cache.draft.id);
    const foreign=await tablet.request.get(base+"/api/ranzenmesse/drafts?id="+first.cache.draft.id,{headers:{"X-Ranzen-Workspace":workspace}});
    expect(foreign.status()).toBe(404);
  }
  for(const context of contexts) await context.close();
  // Saved snapshots remain unchanged after actual catalogue updates and deactivation.
  await mutation(page,{kind:"product",value:{...value,priceEuro:"299,95",contents:["Geänderter Testlieferumfang"]}});
  await mutation(page,{kind:"active",entity:"product",id:set.id,active:false});
  await page.reload();await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  await expect(page.getByRole("button",{name:"Design wählen: TEST Sterne "+run,exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Design wählen: TEST Planeten "+run,exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Neuer Vorgang",exact:true}).click();
  await expect(page.getByTestId("ranzen-total")).toHaveText(/0,00/);
  await page.getByRole("button",{name:"Gespeicherte Entwürfe öffnen",exact:true}).click();
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Entwurf öffnen",exact:true}).first().click();
  await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  // Normal school-shop cart is a separate, unchanged client flow.
  await page.evaluate(()=>localStorage.setItem("handzettel_schulen_shop_cart_v1",JSON.stringify([{productId:"test-school",name:"TEST Schulheft",price:2.5,quantity:2}])));
  await page.goto(base+"/shop/warenkorb");
  await expect(page.getByText("TEST Schulheft",{exact:true})).toBeVisible();
  await expect(page.getByText(/5,00/).first()).toBeVisible();
  await page.goto(base+"/ranzenmesse");await expect(page.getByTestId("ranzen-total")).toHaveText(/539,85/);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("handzettel_schulen_shop_cart_v1"))[0].quantity)).toBe(2);
  expect(forbidden).toEqual([]);expect(external).toEqual([]);
});
test("Importvorschau und Wiederholung übernehmen ausschließlich ungeprüfte Entwürfe",async({page})=>{
  await login(page);
  await page.getByRole("button",{name:"Import",exact:true}).click();
  await page.getByRole("button",{name:"Importvorschau erstellen",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Geprüfte Importvorschau",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Als inaktive Entwürfe übernehmen",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("inaktive Entwürfe übernommen");
  const record=await catalog(page),imported=record.data.products.filter(p=>p.source?.key.startsWith("ranzen-csv-v1:"));
  expect(imported).toHaveLength(118);expect(record.data.excludedImports).toHaveLength(2);
  expect(imported.every(p=>!p.active&&p.priceCents===null&&!p.sku)).toBeTruthy();
  await page.getByRole("button",{name:"Importvorschau erstellen",exact:true}).click();
  await expect(page.getByText(/0 neue inaktive Entwürfe · 120 bereits bekannt/)).toBeVisible();
  await page.getByRole("button",{name:"Als inaktive Entwürfe übernehmen",exact:true}).click();
  expect((await catalog(page)).data.products.length).toBe(record.data.products.length);
});
