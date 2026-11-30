import {previewSettings} from './ranzen-preview.mjs';
import {randomUUID} from 'node:crypto';
export async function connect(base){
 if(!/^http:\/\/127\.0\.0\.1:433[78]$/.test(base))throw Error('Nur isolierte Loopback-Vorschau erlaubt.');
 const credentials=await previewSettings();const response=await fetch(base+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({username:credentials.ADMIN_USER,password:credentials.ADMIN_PASSWORD})});
 if(!response.ok)throw Error('Lokale Anmeldung fehlgeschlagen.');const cookie=response.headers.get('set-cookie')?.split(';')[0];
 if(!cookie)throw Error('Lokale Sitzung fehlt.');const preview=await fetch(base+'/admin/ranzen',{headers:{Cookie:cookie}});if(!preview.ok||!(await preview.text()).includes('LOKALE TESTUMGEBUNG'))throw Error('Server ist nicht als isolierte Testumgebung bestätigt.');
 return async(path,body)=>{const result=await fetch(base+path,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await result.json();if(!result.ok)throw Error(data.error||String(result.status));return data;};
}
export async function seed(base){const api=await connect(base);let record=await api('/api/admin/ranzen/catalog');
 const mutate=async operation=>{record=await api('/api/admin/ranzen/catalog',{revision:record.revision,operation});};
 let brand=record.data.brands.find(b=>b.name==='TEST Ranzenaufträge');if(!brand){brand={id:randomUUID(),name:'TEST Ranzenaufträge',active:true};await mutate({kind:'brand',value:brand});}
 let model=record.data.models.find(m=>m.brandId===brand.id);if(!model){model={id:randomUUID(),brandId:brand.id,name:'TEST Modell – synthetische Preise',active:true};await mutate({kind:'model',value:model});}
 for(const [sku,name,kind,price] of [['TEST-ORDER-SET','TEST Ranzenset','set','249,95'],['TEST-ORDER-BAG','TEST Sporttasche','accessory','39,95'],['TEST-ORDER-PATCH','TEST Zusatzpatch','accessory','14,95']]){
 if(record.data.products.some(p=>p.sku===sku))continue;
 await mutate({kind:'product',value:{id:randomUUID(),kind,brandId:brand.id,modelId:kind==='set'?model.id:null,name,design:kind==='set'?'TEST Sterne':'TEST Zubehör',sku,description:'Synthetischer Testartikel und Testpreis. Kein tatsächliches BSS-Angebot.',imageUrl:'',priceEuro:price,contents:kind==='set'?['TEST Ranzen','TEST Sportbeutel','TEST Federtasche']:[],contentsConfirmed:kind==='set',availabilityConfirmed:true,sourceReviewed:false,reviewNote:'',compatibleModelIds:kind==='accessory'?[model.id]:[],compatibleVariantIds:[],active:true}});
 }
 const imports=record.data.products.filter(p=>p.source?.key.startsWith('ranzen-csv-v1:'));if(imports.length!==118||imports.some(p=>p.active||p.priceCents!==null))throw Error('Importentwürfe wurden verändert.');
 return {api,products:record.data.products.filter(p=>p.sku.startsWith('TEST-ORDER-'))};
}
if(process.argv[1]?.endsWith('ranzen-orders-fixture.mjs')){const {products}=await seed('http://127.0.0.1:4337');console.log(JSON.stringify(products.map(p=>({sku:p.sku,name:p.name,priceCents:p.priceCents}))));}
