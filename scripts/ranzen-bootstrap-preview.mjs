import { previewSettings } from "./ranzen-preview.mjs";
const base=process.env.RANZEN_PREVIEW_BASE || "http://127.0.0.1:4337";
if (!/^http:\/\/(localhost|127\.0\.0\.1):4337$/.test(base)) throw new Error("Nur die lokale Vorschau auf Port 4337 ist erlaubt.");
const auth=await previewSettings();
const login=await fetch(base+"/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json",Origin:base},body:JSON.stringify({username:auth.ADMIN_USER,password:auth.ADMIN_PASSWORD,next:"/admin/ranzen"})});
if(!login.ok)throw new Error("Lokale Anmeldung fehlgeschlagen; keine Daten übernommen.");
const cookie=login.headers.getSetCookie().find(value=>value.startsWith("hs_admin_session="))?.split(";",1)[0];
if(!cookie)throw new Error("Keine bestätigte Administratorsitzung erhalten.");
async function call(url,body){
  const response=await fetch(base+url,{method:body?"POST":"GET",headers:{Cookie:cookie,Origin:base,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"HTTP "+response.status);return data;
}
const admin=await fetch(base+"/admin/ranzen",{headers:{Cookie:cookie},redirect:"manual"});
const html=await admin.text();
if(admin.status!==200||!html.includes("LOKALE TESTUMGEBUNG"))throw new Error("Lokale Vorschau nicht bestätigt.");
const before=await call("/api/admin/ranzen/catalog");
const preview=await call("/api/admin/ranzen/import",{revision:before.revision,preview:true,bundled:true});
const imported=await call("/api/admin/ranzen/import",{revision:before.revision,preview:false,bundled:true});
const publicCatalog=await call("/api/ranzenmesse/catalog");
const result={preview:preview.report,import:imported.report,totalProducts:imported.data.products.length,activeProducts:publicCatalog.data.products.length,unapproved:imported.data.products.filter(p=>!p.active&&p.priceCents===null).length,excluded:imported.data.excludedImports.length};
if(result.totalProducts!==118||result.activeProducts!==0||result.unapproved!==118||result.excluded!==2)throw new Error("Unerwarteter Bestand; keine automatische Bereinigung.");
const selection=await fetch(base+"/ranzenmesse",{headers:{Cookie:cookie},redirect:"manual"});
if(selection.status!==200||!(await selection.text()).includes("Ranzenset auswählen"))throw new Error("Auswahlseite nicht bestätigt.");
console.log(JSON.stringify({verified:true,...result,admin:base+"/admin/ranzen",selection:base+"/ranzenmesse"},null,2));
