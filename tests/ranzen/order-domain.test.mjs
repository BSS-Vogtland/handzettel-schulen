import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { customerSchema, transitionOrder, pickupReady, completelyIssued, requireConfirmedQuote } from '../../lib/ranzen/order-domain.ts';
const at='2026-11-26T12:00:00Z';
function initial() { return {paidAt:null,paidBy:null,audit:[],events:[],lines:[{lineId:randomUUID(),immediate:1,pickup:1,issuedImmediate:0,readyPickup:0,issuedPickup:0}]}; }
test('Kunde benötigt Namen und gültige E-Mail, keine Pflichttelefonnummer',()=>{
 assert.equal(customerSchema.parse({name:'Test',email:'test@example.invalid'}).phone,'');
 assert.throws(()=>customerSchema.parse({name:'',email:'ungueltig'}));
});
test('Zahlung erzeugt genau ein Ereignis und bestätigt keine Übergabe',()=>{
 let state=initial(); state=transitionOrder(state,{kind:'paid'},'admin',at);
 assert.equal(state.events.length,1); assert.equal(state.lines[0].issuedImmediate,0);
 assert.deepEqual(transitionOrder(state,{kind:'paid'},'admin',at),state);
});
test('Geteilte Mengen: Bereitstellung vor Zahlung, Abholmail erst bezahlt und bereit',()=>{
 let state=initial(); const lineId=state.lines[0].lineId;
 assert.throws(()=>transitionOrder(state,{kind:'pickupMail'},'admin',at));
 state=transitionOrder(state,{kind:'quantities',lineId,issuedImmediate:0,readyPickup:1,issuedPickup:0},'admin',at);
 assert.equal(pickupReady(state),true);
 assert.throws(()=>transitionOrder(state,{kind:'pickupMail'},'admin',at));
 state=transitionOrder(state,{kind:'paid'},'admin',at);
 state=transitionOrder(state,{kind:'pickupMail'},'admin',at);
 assert.deepEqual(transitionOrder(state,{kind:'pickupMail'},'admin',at),state);
 state=transitionOrder(state,{kind:'quantities',lineId,issuedImmediate:1,readyPickup:1,issuedPickup:1},'admin',at);
 assert.equal(completelyIssued(state),true); assert.equal(pickupReady(state),false);
 assert.throws(()=>transitionOrder(state,{kind:'quantities',lineId,issuedImmediate:2,readyPickup:1,issuedPickup:1},'admin',at));
});
test('Veraltete Abschlussbestätigung wird abgewiesen',()=>{
 assert.throws(()=>requireConfirmedQuote('alt','neu'));
 requireConfirmedQuote('gleich','gleich');
});

test('Abschluss verwendet aktuelle Preise und lehnt deaktivierte Sets und falsche Aufteilung ab',async()=>{
 const {emptyCatalog,blankProduct,prepareDraft}=await import('../../lib/ranzen/domain.ts');
 const {currentOrderQuote}=await import('../../lib/ranzen/order-domain.ts');
 const catalog=emptyCatalog(),brand={id:randomUUID(),name:'TEST',active:true},model={id:randomUUID(),brandId:brand.id,name:'TEST Modell',active:true};
 catalog.brands.push(brand);catalog.models.push(model);
 const product={...blankProduct(brand.id),modelId:model.id,name:'TEST Set',design:'TEST Sterne',sku:'TEST-SKU',priceCents:24995,contents:['TEST Ranzen'],contentsConfirmed:true,availabilityConfirmed:true,active:true};catalog.products.push(product);
 const draft=prepareDraft({id:randomUUID(),revision:0,title:'TEST',lines:[{lineId:randomUUID(),productId:product.id,parentLineId:null,quantity:2}]},catalog,null);
 const fulfillment=[{lineId:draft.lines[0].lineId,immediate:1}];
 assert.equal(currentOrderQuote(draft,catalog,fulfillment).totalCents,49990);
 product.priceCents=29995;const quote=currentOrderQuote(draft,catalog,fulfillment);assert.equal(quote.totalCents,59990);assert.equal(quote.changes.length,1);assert.equal(draft.lines[0].snapshot.priceCents,24995);
 assert.throws(()=>currentOrderQuote(draft,catalog,[{lineId:draft.lines[0].lineId,immediate:3}]));
 product.active=false;assert.throws(()=>currentOrderQuote(draft,catalog,fulfillment));
});
