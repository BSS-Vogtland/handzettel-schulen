import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { LocalRanzenRepository } from "../../lib/ranzen/repository.ts";
import { emptyCatalog, prepareDraft } from "../../lib/ranzen/domain.ts";

test("Echte lokale PostgreSQL-Migration: RLS, Rechte, CAS und Tablettrennung", async () => {
  const db=await PGlite.create();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; alter default privileges in schema public grant all on tables to service_role; create table school_products(id int primary key, name text); insert into school_products values(1,'Unverändert');");
    await db.exec(await readFile(new URL("../../supabase/migrations/20261126085640_ranzen_catalog_and_drafts.sql",import.meta.url),"utf8"));
    const policies=await db.query("select relname,relrowsecurity from pg_class where relname in ('school_ranzen_catalog','school_ranzen_drafts','school_ranzen_images')");
    assert.equal(policies.rows.length,3); assert.ok(policies.rows.every(row=>row.relrowsecurity));
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role "+role);
      for(const table of ["school_ranzen_catalog","school_ranzen_drafts","school_ranzen_images"])
        await assert.rejects(db.query("select * from "+table),/permission denied/);
      await db.exec("reset role");
    }
    await db.exec("grant usage on schema public to service_role; set role service_role");
    const repo=new LocalRanzenRepository(db),initial=await repo.catalog();
    assert.equal(initial.revision,0);
    const results=await Promise.allSettled([repo.saveCatalog(0,emptyCatalog(),"tester"),repo.saveCatalog(0,emptyCatalog(),"tester")]);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(results.find(r=>r.status==="rejected").reason.status,409);
    const ids=[];
    for(let i=0;i<4;i++) {
      const workspace=String(i).repeat(64),draft=prepareDraft({id:randomUUID(),revision:0,title:"TEST "+i,lines:[]},emptyCatalog(),null);
      await repo.saveDraft(0,draft,workspace,"same-account"); ids.push(draft.id);
      assert.equal((await repo.listDrafts(workspace,"same-account")).length,1);
      assert.equal(await repo.draft(draft.id,workspace,"different-account"),null);
      assert.equal(await repo.draft(draft.id,"f".repeat(64),"same-account"),null);
      await assert.rejects(repo.saveDraft(0,draft,workspace,"same-account"),e=>e.status===409);
      const next={...draft,revision:2};
      await repo.saveDraft(1,next,workspace,"same-account");
      await assert.rejects(repo.saveDraft(1,next,workspace,"same-account"),e=>e.status===409);
    }
    assert.equal(new Set(ids).size,4);
    const image={id:randomUUID(),content_type:"image/webp",content_base64:"dGVzdA==",created_by:"tester"};
    await repo.saveImage(image); assert.equal((await repo.image(image.id)).content_base64,image.content_base64);
    await assert.rejects(db.exec("delete from school_ranzen_drafts"),/permission denied/);
    await db.exec("reset role"); assert.deepEqual((await db.query("select * from school_products")).rows,[{id:1,name:"Unverändert"}]);
  } finally { await db.close(); }
});
