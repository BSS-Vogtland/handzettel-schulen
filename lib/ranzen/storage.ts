import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { LocalRanzenRepository, SupabaseRanzenRepository, type RanzenRepository } from "./repository.ts";
import { RanzenError } from "./domain.ts";
import { validateHostedRanzenTest } from "./hosted-test";

const shared = globalThis as typeof globalThis & { ranzenRepository?: Promise<RanzenRepository> };
export const localPreview = () => process.env.RANZEN_LOCAL_PREVIEW === "1";
export function repository(): Promise<RanzenRepository> {
  if (!shared.ranzenRepository) {
    shared.ranzenRepository = createRepository().catch(error => { delete shared.ranzenRepository; throw error; });
  }
  return shared.ranzenRepository;
}
async function createRepository(): Promise<RanzenRepository> {
  validateHostedRanzenTest(process.env);
  if (localPreview()) {
    if (process.env.VERCEL || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:9" || !process.env.RANZEN_LOCAL_DB_PATH)
      throw new RanzenError("Lokale Testdatenbank darf nicht mit einer Cloud-Konfiguration laufen.", 503);
    const { PGlite } = await import("@electric-sql/pglite");
    const directory = path.resolve(process.env.RANZEN_LOCAL_DB_PATH);
    await mkdir(directory, { recursive: true });
    const db = await PGlite.create(directory);
    await db.exec("do $$ begin if not exists(select from pg_roles where rolname='anon') then create role anon; end if; if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists(select from pg_roles where rolname='service_role') then create role service_role bypassrls; end if; end $$;");
    const existing = await db.query<{ name: string | null }>("select to_regclass('public.school_ranzen_catalog')::text as name");
    if (!existing.rows[0].name) {
      await db.exec(await readFile(path.join(process.cwd(), "supabase/migrations/20261126085640_ranzen_catalog_and_drafts.sql"), "utf8"));
    }
    const orders = await db.query<{name:string|null}>("select to_regclass('public.school_ranzen_orders')::text as name");
    if (!orders.rows[0].name) {
      const sql = await readFile(path.join(process.cwd(), "supabase/migrations/20261126135914_ranzen_orders.sql"), "utf8");
      await db.transaction(tx => tx.exec(sql));
    }
    const actions = await db.query<{ name: string | null }>("select to_regclass('public.school_ranzen_order_actions')::text as name");
    if (!actions.rows[0].name) {
      const sql = await readFile(path.join(process.cwd(), "supabase/migrations/20261130111233_ranzen_order_management.sql"), "utf8");
      await db.transaction(tx => tx.exec(sql));
    }
    const mail = await db.query<{ name: string | null }>("select to_regclass('public.school_ranzen_mail')::text as name");
    if (!mail.rows[0].name) {
      const sql = await readFile(path.join(process.cwd(), "supabase/migrations/20261130135618_ranzen_mail.sql"), "utf8");
      await db.transaction(tx => tx.exec(sql));
    }
    const acceptance = await db.query<{ name: string | null }>("select to_regclass('public.school_ranzen_smtp_acceptance')::text as name");
    if (!acceptance.rows[0].name) {
      const sql = await readFile(path.join(process.cwd(), "supabase/migrations/20261130161557_ranzen_smtp_acceptance.sql"), "utf8");
      await db.transaction(tx => tx.exec(sql));
    }
    const ordering = await db.query<{ name: string | null }>("select to_regprocedure('public.ranzen_mail_pickup_unblocked(uuid,text)')::text as name");
    if (!ordering.rows[0].name) {
      const sql = await readFile(path.join(process.cwd(), "supabase/migrations/20261130180836_ranzen_mail_ordering.sql"), "utf8");
      await db.transaction(tx => tx.exec(sql));
    }
    await db.exec("grant usage on schema public to service_role; set role service_role;");
    return new LocalRanzenRepository(db);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new RanzenError("Ranzen-Datenbank ist noch nicht konfiguriert.", 503);
  return new SupabaseRanzenRepository(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
}
