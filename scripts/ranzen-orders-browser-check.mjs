import {chromium,expect} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {previewSettings} from './ranzen-preview.mjs';
import {seed} from './ranzen-orders-fixture.mjs';
const base='http://127.0.0.1:4337',proof='tmp/ranzen-orders-browser-proof.json';
const auth=await previewSettings();
const browser=await chromium.launch({headless:true,chromiumSandbox:true});
try{
 const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();
 await page.goto(base+'/admin/login?next=/ranzenmesse');
 await page.getByRole('button',{name:'Nur notwendige',exact:true}).click({timeout:5000}).catch(()=>{});
 await page.locator('input[autocomplete=username]').fill(auth.ADMIN_USER);await page.locator('input[autocomplete=current-password]').fill(auth.ADMIN_PASSWORD);await page.locator('button[type=submit]').click();await expect(page).toHaveURL(base+'/ranzenmesse');
 const request=async(body)=>{const response=await page.request.post(base+'/api/ranzenmesse/orders',{data:body,headers:{Origin:base}});return {status:response.status(),data:await response.json()};};
 if(process.argv.includes('--verify-restart')){
  const before=JSON.parse(await readFile(proof,'utf8'));
  await page.goto(base+'/admin/ranzen');
  await page.locator('a[href="/admin/ranzen/auftraege"]').click();
  await expect(page).toHaveURL(base+'/admin/ranzen/auftraege');
  const orderLink=page.getByRole('link',{name:before.order.number,exact:true});
  await expect(orderLink).toBeVisible({timeout:90000});
  await expect(page.locator('article').filter({has:page.locator('h2 > a[href*="?id="]')})).not.toHaveCount(1);
  await orderLink.click();
  await expect(page).toHaveURL(base+'/admin/ranzen/auftraege?id='+before.order.id);
  await expect(page.locator('h2 > a[href*="?id="]')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:before.order.number,exact:true})).toBeVisible();
  const response=await page.request.get(base+'/api/ranzenmesse/orders?id='+before.order.id);expect(response.status()).toBe(200);expect((await response.json()).order).toEqual(before.order);await page.reload();await expect(page.getByText(before.order.customer.name,{exact:true})).toBeVisible();
  await page.screenshot({path:'tmp/ranzen-order-detail.png',fullPage:true});
  console.log(JSON.stringify({restartVerified:true,number:before.order.number,id:before.order.id}));
 }else{
  const {api,products}=await seed(base);await page.reload();await page.getByRole('combobox',{name:'Marke',exact:true}).selectOption({label:'TEST Ranzenaufträge'});
  await page.getByRole('button',{name:'Design wählen: TEST Sterne',exact:true}).click();await page.getByRole('button',{name:'Set in den Warenkorb',exact:true}).click();
  await page.getByRole('button',{name:'Menge erhöhen',exact:true}).first().click();
  for(const name of ['TEST Sporttasche','TEST Zusatzpatch'])await page.getByRole('button',{name:'Zubehör hinzufügen: '+name,exact:true}).click();
  await page.getByRole('link',{name:'Kundenauftrag abschließen',exact:true}).click();await page.getByLabel('Kundenname',{exact:true}).fill('TEST Kunde – isolierter Praxistest');await page.getByLabel('E-Mail-Adresse',{exact:true}).fill('ranzen-test@example.invalid');await page.getByRole('spinbutton').first().fill('1');
  await page.getByRole('button',{name:'Zusammenstellung prüfen',exact:true}).click();await expect(page.getByRole('heading',{name:'Aktuelle Zusammenstellung bestätigen'})).toBeVisible();
  let submitted;page.on('request',req=>{if(req.url()===base+'/api/ranzenmesse/orders'&&req.method()==='POST'){const body=req.postDataJSON();if(body.confirmed)submitted=body;}});
  await page.getByRole('button',{name:'Angaben bestätigen und Auftrag speichern'}).click();await expect(page).toHaveURL(/\/admin\/ranzen\/auftraege\?id=/);
  const id=new URL(page.url()).searchParams.get('id');const order=(await (await page.request.get(base+'/api/ranzenmesse/orders?id='+id)).json()).order;
  expect(order.totalCents).toBe(55480);expect(order.paidAt).toBeNull();expect(order.lines.every(line=>line.issuedImmediate===0&&line.issuedPickup===0)).toBeTruthy();expect(order.lines[0].immediate).toBe(1);expect(order.lines[0].pickup).toBe(1);
  await page.reload();await expect(page.getByRole('heading',{name:order.number,exact:true})).toBeVisible();
  const repeats=await Promise.all(Array.from({length:4},()=>request(submitted)));expect(repeats.every(r=>r.status===200&&r.data.order.id===id)).toBeTruthy();
  expect((await request({...submitted,customer:{...submitted.customer,name:'TEST abweichend'}})).status).toBe(409);
  const raceBody={...submitted,completionId:randomUUID()};const races=await Promise.all(Array.from({length:4},()=>request(raceBody)));expect(races.every(r=>r.status===200&&r.data.order.id===races[0].data.order.id)).toBeTruthy();
  const separate=await Promise.all(Array.from({length:4},()=>request({...submitted,completionId:randomUUID()})));expect(separate.every(r=>r.status===200)).toBeTruthy();expect(new Set(separate.map(r=>r.data.order.number)).size).toBe(4);
  const before=(await api('/api/ranzenmesse/orders')).orders.length;expect((await request({...submitted,completionId:randomUUID(),fulfillment:[]})).status).toBe(400);expect((await api('/api/ranzenmesse/orders')).orders.length).toBe(before);
  const set=products.find(p=>p.kind==='set');const {source,priceCents,...value}=set;void source;const mutate=async operation=>{const c=await api('/api/admin/ranzen/catalog');await api('/api/admin/ranzen/catalog',{revision:c.revision,operation});};
  const fresh={...submitted,completionId:randomUUID()};delete fresh.confirmed;
  try{await mutate({kind:'product',value:{...value,priceEuro:'299,95',contents:['TEST geänderter Lieferumfang']}});expect((await api("/api/ranzenmesse/orders?id="+id)).order).toEqual(order);const changed=await request(fresh);expect(changed.status).toBe(200);expect(changed.data.quote.changes.length).toBeGreaterThan(0);expect((await request({...fresh,confirmed:submitted.confirmed})).status).toBe(409);await mutate({kind:'active',entity:'product',id:set.id,active:false});expect((await request(fresh)).status).toBe(400);}finally{await mutate({kind:'product',value:{...value,priceEuro:(priceCents/100).toFixed(2)}});}
  const anonymous=await browser.newContext();expect((await anonymous.request.get(base+'/api/ranzenmesse/orders')).status()).toBe(401);await anonymous.close();
  expect((await page.request.post(base+'/api/ranzenmesse/orders',{data:submitted,headers:{Origin:'https://untrusted.example'}})).status()).toBe(403);
  await writeFile(proof,JSON.stringify({order},null,2));await page.screenshot({path:'tmp/ranzen-order-detail.png',fullPage:true});console.log(JSON.stringify({browserPassed:true,reloadPassed:true,concurrentRetriesPassed:true,priceAndActivationChecksPassed:true,number:order.number,id}));
 }
}finally{await browser.close();}
