import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
test('Dateibasierte atomare Aufträge, Nebenläufigkeit, Idempotenz und Neustart',async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'ranzen-order-test-'));let db=await PGlite.create(directory);
 try{
 await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
 await db.exec(await readFile('supabase/migrations/20261126085640_ranzen_catalog_and_drafts.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261126135914_ranzen_orders.sql','utf8'));
 const revision=(await db.query('select revision from school_ranzen_catalog')).rows[0].revision;
 await db.exec('grant usage on schema public to service_role;set role service_role');
 const completion=randomUUID(),payload={lines:[{name:'TEST'}],totalCents:24995,paidAt:null};
 const create=(id=completion,hash='a'.repeat(64),data=payload)=>db.query('select ranzen_order_create($1,$2,$3,$4,$5) value',[id,'TEST admin',hash,revision,JSON.stringify(data)]);
 const results=await Promise.all(Array.from({length:4},()=>create()));const order=results[0].rows[0].value;
 assert.ok(results.every(result=>result.rows[0].value.id===order.id));assert.equal((await db.query('select count(*)::int count from school_ranzen_orders')).rows[0].count,1);
 await assert.rejects(create(completion,'b'.repeat(64)));
 await assert.rejects(create(randomUUID(),'a'.repeat(64),{lines:[],totalCents:1,paidAt:null}));
 assert.equal((await db.query('select count(*)::int count from school_ranzen_orders')).rows[0].count,1);
 const others=await Promise.all(Array.from({length:4},()=>create(randomUUID())));assert.equal(new Set(others.map(result=>result.rows[0].value.number)).size,4);
 await db.exec('reset role');await db.query("select setval('school_ranzen_orders_order_no_seq',100000000)");await db.exec('set role service_role');assert.equal((await create(randomUUID())).rows[0].value.number,'RZ-100000001');
 await db.exec('reset role;set role anon');await assert.rejects(db.query('select * from school_ranzen_orders'));await assert.rejects(db.query('select ranzen_order_list()'));
 await db.close();db=await PGlite.create(directory);
 const reopened=(await db.query('select ranzen_order_lookup($1) value',[order.id])).rows[0].value;assert.deepEqual(reopened,order);
 }finally{await db.close();assert.equal(path.dirname(path.resolve(directory)),path.resolve(tmpdir()));assert.ok(path.basename(directory).startsWith("ranzen-order-test-"));await rm(directory,{recursive:true,force:true});}
});
