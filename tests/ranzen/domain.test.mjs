import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { blankProduct, changeCatalog, compatible, emptyCatalog, parseEuro, prepareDraft, publicCatalog, selectable, validateCatalog, draftWarnings } from "../../lib/ranzen/domain.ts";
import { importRows, parseCsv } from "../../lib/ranzen/import.ts";
import { freshDraft, getRanzenWorkspace, readRanzenCart, writeRanzenCart } from "../../lib/ranzen/cart.ts";
export function fixture() {
  const brand = { id: randomUUID(), name: "TEST Ranzen", active: true };
  const model = { id: randomUUID(), brandId: brand.id, name: "TEST Modell", active: true };
  const set = { ...blankProduct(brand.id), modelId: model.id, name: "TEST Set", design: "Sterne", sku: "TEST-SET", priceCents: 24995, active: true, contents: ["Ranzen", "Kleiner Sportbeutel", "Federtasche", "Schlampermappe", "Enthaltenes Patch"], contentsConfirmed: true, availabilityConfirmed: true };
  const accessory = { ...blankProduct(brand.id, "accessory"), name: "TEST große Sporttasche", sku: "TEST-ACC", priceCents: 3995, active: true, availabilityConfirmed: true, compatibleModelIds: [model.id] };
  return { catalog: validateCatalog({ ...emptyCatalog(), brands: [brand], models: [model], products: [set, accessory] }), set, accessory, brand, model };
}
export function requestFor(set, accessory) {
  const lineId = randomUUID();
  return { id: randomUUID(), revision: 0, title: "TEST Entwurf", lines: [{ lineId, productId: set.id, quantity: 2, parentLineId: null }, ...(accessory ? [{ lineId: randomUUID(), productId: accessory.id, quantity: 1, parentLineId: lineId }] : [])] };
}
test("Europreise bleiben exakt; ungültige Formate werden verworfen", () => {
  for (const [value, cents] of [["249,95",24995],["24.95",2495],["0,01",1],["19,9",1990],["1000000,00",100000000],["",null]]) assert.equal(parseEuro(value), cents);
  for (const value of ["0","-2","1e3","1,234","1.000,00","NaN"," 01,00 ","1000000,01","€24"]) assert.throws(() => parseEuro(value));
});
test("Duplizieren erzeugt eigene ID, leere SKU und inaktives Design; SKU ist eindeutig", () => {
  const { catalog,set } = fixture();
  const copy = changeCatalog(catalog,{kind:"duplicate",id:set.id});
  const p = copy.catalog.products.find(p=>p.id===copy.changedId);
  assert.notEqual(p.id,set.id); assert.equal(p.active,false); assert.equal(p.sku,""); assert.equal(p.availabilityConfirmed,false);
  assert.deepEqual(p.contents,set.contents);
  p.sku=" test-set "; assert.throws(()=>validateCatalog(copy.catalog),/Artikelnummer/);
  assert.equal(catalog.products.length,2);
});
test("Modellvorlage bleibt getrennt und Modellaktionen prüfen die Designzugehörigkeit", () => {
  const { catalog, model, set, accessory } = fixture();
  const otherModel = { ...model, id: randomUUID(), name: "TEST anderes Modell" };
  const other = { ...set, id: randomUUID(), modelId: otherModel.id, sku: "TEST-OTHER" };
  catalog.models.push(otherModel);
  catalog.products.push(other);
  const withTemplate = changeCatalog(catalog, { kind: "model", value: { ...model, setTemplate: ["Neue Vorlage"] } }).catalog;
  assert.deepEqual(withTemplate.products[0].contents, set.contents);
  const apply = { kind: "applyTemplate", modelId: model.id, designIds: [set.id], confirmed: true };
  assert.throws(() => changeCatalog(withTemplate, { ...apply, confirmed: false }));
  assert.throws(() => changeCatalog(withTemplate, { ...apply, designIds: [set.id, other.id] }), /ungültige Designs/);
  const result = changeCatalog(withTemplate, apply).catalog;
  assert.deepEqual(result.products[0].contents, ["Neue Vorlage"]);
  assert.deepEqual(result.products[2].contents, other.contents);
  const assignment = { kind: "modelAccessory", modelId: model.id, accessoryId: accessory.id, allDesigns: false, designIds: [other.id], deactivate: false };
  assert.throws(() => changeCatalog(result, assignment), /ungültige Designs/);
  assert.throws(() => changeCatalog(result, { ...assignment, designIds: [] }), /Zubehör benötigt/);
  const cleared = changeCatalog(result, { ...assignment, designIds: [], deactivate: true }).catalog.products[1];
  assert.equal(cleared.active, false);
  assert.deepEqual(cleared.compatibleModelIds, []);
});
test("Modell- und Designstatus sind getrennt; ausgeschlossene Sortimente sind nie auswählbar", () => {
  const { catalog,set,model }=fixture();
  const second={...structuredClone(set),id:randomUUID(),design:"Planeten",sku:"TEST-2"}; catalog.products.push(second);
  let result=changeCatalog(catalog,{kind:"active",entity:"product",id:set.id,active:false}).catalog;
  assert.equal(selectable(result.products[0],result),false); assert.equal(selectable(result.products[2],result),true);
  result=changeCatalog(result,{kind:"active",entity:"model",id:model.id,active:false}).catalog;
  assert.equal(publicCatalog(result).products.length,1); // only accessory remains; it is never offered without a matching set
  for(const name of ["School Mood","Schoolmood","Schultüte","Zuckertüten"]) {
    const c=structuredClone(catalog); c.products[0].name=name;
    assert.equal(selectable(c.products[0],c),false); assert.throws(()=>validateCatalog(c),/ausgeschlossen/);
  }
});
test("Setbestandteile sind keine Zusatzkosten; Zubehör braucht explizite Freigabe", () => {
  const {catalog,set,accessory}=fixture();
  assert.equal(compatible(accessory,set),true);
  const d=prepareDraft(requestFor(set,accessory),catalog,null);
  assert.equal(d.totalCents,53985); assert.equal(d.lines.length,2); assert.equal(d.lines[0].snapshot.contents.length,5);
  accessory.compatibleModelIds=[]; accessory.design=set.design;
  assert.equal(compatible(accessory,set),false);
  const c=structuredClone(catalog); c.products[1].compatibleModelIds=[];
  assert.throws(()=>validateCatalog(c),/ausdrücklich/);
  c.products[1].active=false; assert.throws(()=>prepareDraft(requestFor(set,accessory),c,null),/nicht mehr auswählbar/);
  const incomplete=structuredClone(catalog); incomplete.products[0].contents=["5-teilig"];
  assert.throws(()=>validateCatalog(incomplete),/Teilezahl/);
});
test("Gespeicherte Preise, Bezeichnungen und Setinhalte überleben spätere Katalogpflege", () => {
  const {catalog,set,accessory}=fixture(), input=requestFor(set,accessory);
  const old=prepareDraft(input,catalog,null);
  const c=structuredClone(catalog); c.products[0].priceCents=29995; c.products[0].name="Geändert"; c.products[0].contents=["Anderer Inhalt"];
  const saved=prepareDraft({...input,revision:1},c,old);
  assert.deepEqual(saved.lines,old.lines); assert.equal(saved.totalCents,old.totalCents);
  assert.ok(draftWarnings(saved,c).length);
  c.products[0].active=false;
  assert.doesNotThrow(()=>prepareDraft({...input,revision:1},c,old));
  assert.throws(()=>prepareDraft({...input,revision:1,lines:input.lines.map((l,i)=>i?l:{...l,quantity:3})},c,old),/reduziert/);
  assert.throws(()=>prepareDraft({...input,revision:0},c,old),/inzwischen/);
  assert.throws(()=>prepareDraft({...input,priceCents:1},catalog,null));
});
test("Zubehör lässt sich nicht ohne Set oder mit einem anderen Set einschleusen", () => {
  const {catalog,set,accessory}=fixture();
  const input=requestFor(set,accessory); input.lines.shift();
  assert.throws(()=>prepareDraft(input,catalog,null),/zugehöriges/);
  const second={...set,id:randomUUID(),sku:"NEW",modelId:randomUUID()};
  catalog.models.push({...catalog.models[0],id:second.modelId,name:"Anderes Modell"}); catalog.products.push(second);
  assert.throws(()=>prepareDraft(requestFor(second,accessory),catalog,null),/nicht ausdrücklich/);
});
test("120 Quellenpositionen: 118 sichere Entwürfe, 2 Ausschlüsse, keine erfundenen Angaben", async () => {
  const csv=await readFile(new URL("../../data/ranzen/BSS_Messe_Artikel_Pruefliste.csv",import.meta.url),"utf8");
  const review=JSON.parse(await readFile(new URL("../../data/ranzen/source-review.json",import.meta.url),"utf8"));
  const rows=parseCsv(csv); assert.equal(rows.length,120);
  const result=importRows(rows,emptyCatalog(),review);
  assert.equal(result.added,118); assert.equal(result.excluded,2);
  assert.equal(result.catalog.products.filter(p=>p.kind==="set").length,94);
  assert.equal(result.catalog.products.filter(p=>p.source.matrix==="blocked").length,12);
  for(const p of result.catalog.products) {assert.equal(p.active,false);assert.equal(p.priceCents,null);assert.equal(p.sku,"");assert.deepEqual(p.contents,[]);assert.deepEqual(p.compatibleModelIds,[]);}
  result.catalog.products[0].name="Bewusste manuelle Änderung";
  const repeated=importRows(rows,result.catalog,review);
  assert.equal(repeated.added,0);assert.equal(repeated.skipped,120);assert.equal(repeated.catalog.products[0].name,"Bewusste manuelle Änderung");
  assert.equal(publicCatalog(repeated.catalog).products.length,0);
});
test("CSV validiert Spalten, Anführungszeichen und stabile IDs", () => {
  assert.throws(()=>parseCsv('x,x\n1,2'));
  assert.throws(()=>parseCsv('"offen'));
  const header="Import-ID;Marke;Art;Modell;Design;Bezeichnung;Artikelnummer;Beschreibung;Setinhalt;Bild-URL;Historischer Preis EUR\n";
  const rows=parseCsv(header+'ABC;TEST;Set;Modell;Motiv;"Set; Beispiel";12;"Text mit ""Zitat""";Ranzen|Patch;;249,95\n');
  const first=importRows(rows); assert.deepEqual(first.catalog.products[0].contents,["Ranzen","Patch"]);
  rows[0].Bezeichnung="Geändert";assert.equal(importRows(rows,first.catalog).skipped,1);
  assert.throws(()=>parseCsv(header+"zu;wenig"));
});
test("Browserentwürfe nutzen getrennte Schlüssel und überleben Neuladen", () => {
  const entries=new Map([["handzettel_schulen_shop_cart_v1",'{"untouched":true}']]);
  const storage={getItem:key=>entries.get(key)||null,setItem:(key,value)=>entries.set(key,value)};
  const workspace=getRanzenWorkspace(storage),draft=freshDraft();
  writeRanzenCart(storage,workspace,draft,true);
  assert.equal(getRanzenWorkspace(storage),workspace);
  assert.equal(readRanzenCart(storage,workspace).draft.id,draft.id);
  assert.equal(readRanzenCart(storage,randomUUID()),null);
  assert.equal(entries.get("handzettel_schulen_shop_cart_v1"),'{"untouched":true}');
});

test("Origin-Prüfung bleibt strikt und unterstützt konfigurierte Loopback-Adressen", async()=>{
  const {mutationOriginMatches}=await import("../../lib/ranzen/origin.ts");
  assert.equal(mutationOriginMatches("http://127.0.0.1:4337","http://localhost:4337","http://127.0.0.1:4337"),true);
  for(const origin of [null,"null","https://untrusted.example","http://localhost:4337","http://127.0.0.1:4338"])
    assert.equal(mutationOriginMatches(origin,"http://localhost:4337","http://127.0.0.1:4337"),false);
  assert.equal(mutationOriginMatches("https://shop.example","https://shop.example"),true);
  assert.equal(mutationOriginMatches("https://shop.example","https://shop.example","invalid"),false);
});
