import type { SupabaseClient } from "@supabase/supabase-js";
import type { PGlite } from "@electric-sql/pglite";
import { catalogSchema, RanzenError, type Catalog, type CatalogRecord, type Draft } from "./domain.ts";

type OrderRpc = "ranzen_order_lookup" | "ranzen_order_list" | "ranzen_order_create"
  | "ranzen_order_search" | "ranzen_order_history" | "ranzen_order_apply" | "ranzen_order_apply_with_mail"
  | "ranzen_mail_list" | "ranzen_mail_command" | "ranzen_mail_claim" | "ranzen_mail_claim_acceptance"
  | "ranzen_mail_prepare" | "ranzen_mail_finish";

export type ImageRecord = { id: string; content_type: string; content_base64: string; created_by: string };
export interface RanzenRepository {
  orderRpc(name: OrderRpc, args: Record<string, unknown>): Promise<unknown>;
  catalog(): Promise<CatalogRecord>;
  saveCatalog(revision: number, catalog: Catalog, actor: string): Promise<CatalogRecord>;
  listDrafts(workspace: string, owner: string): Promise<Draft[]>;
  draft(id: string, workspace: string, owner: string): Promise<Draft | null>;
  saveDraft(previousRevision: number, draft: Draft, workspace: string, owner: string): Promise<Draft>;
  image(id: string): Promise<ImageRecord | null>;
  saveImage(record: ImageRecord): Promise<void>;
}
function databaseError(error: unknown): never {
  if (error && typeof error === "object" && "code" in error && error.code === "23505")
    throw new RanzenError("Eintrag existiert bereits. Bitte neu laden.", 409);
  throw new RanzenError("Ranzen-Datenbank nicht verfügbar oder noch nicht eingerichtet. Es wurde nichts als erfolgreich gespeichert bestätigt.", 503);
}
function catalogRecord(row: CatalogRecord): CatalogRecord {
  return { ...row, data: catalogSchema.parse(row.data) };
}
function orderDatabaseError(error: unknown): never { if(error && typeof error === "object" && "code" in error && error.code === "P0001") throw new RanzenError("Abschluss-ID bereits anders verwendet oder Katalog geändert. Auftragsübersicht und Zusammenstellung erneut prüfen.",409); databaseError(error); }
const conflict = () => new RanzenError("Inzwischen geändert. Bitte neu laden; deine Eingaben wurden nicht überschrieben.", 409);
export class SupabaseRanzenRepository implements RanzenRepository {
  constructor(private client: SupabaseClient) {}
  async orderRpc(name: OrderRpc, args: Record<string, unknown>) { const {data,error}=await this.client.rpc(name,args); if(error) orderDatabaseError(error); return data; }
  async catalog() {
    const { data, error } = await this.client.from("school_ranzen_catalog").select("revision,data,updated_at").eq("id", true).single();
    if (error || !data) databaseError(error);
    return catalogRecord(data as CatalogRecord);
  }
  async saveCatalog(revision: number, catalog: Catalog, actor: string) {
    const { data, error } = await this.client.from("school_ranzen_catalog")
      .update({ revision: revision + 1, data: catalog, updated_by: actor, updated_at: new Date().toISOString() })
      .eq("id", true).eq("revision", revision).select("revision,data,updated_at").maybeSingle();
    if (error) databaseError(error);
    if (!data) throw conflict();
    return catalogRecord(data as CatalogRecord);
  }
  async listDrafts(workspace: string, owner: string) {
    const { data, error } = await this.client.from("school_ranzen_drafts").select("data")
      .eq("workspace_hash", workspace).eq("owner", owner).order("updated_at", { ascending: false }).limit(100);
    if (error) databaseError(error);
    return (data || []).map(row => row.data as Draft);
  }
  async draft(id: string, workspace: string, owner: string) {
    const { data, error } = await this.client.from("school_ranzen_drafts").select("data")
      .eq("id", id).eq("workspace_hash", workspace).eq("owner", owner).maybeSingle();
    if (error) databaseError(error);
    return data ? data.data as Draft : null;
  }
  async saveDraft(previousRevision: number, draft: Draft, workspace: string, owner: string) {
    if (previousRevision === 0) {
      const { error } = await this.client.from("school_ranzen_drafts").insert({
        id: draft.id, workspace_hash: workspace, owner, revision: draft.revision, data: draft, updated_at: draft.updatedAt,
      });
      if (error) databaseError(error);
    } else {
      const { data, error } = await this.client.from("school_ranzen_drafts")
        .update({ revision: draft.revision, data: draft, updated_at: draft.updatedAt })
        .eq("id", draft.id).eq("workspace_hash", workspace).eq("owner", owner).eq("revision", previousRevision)
        .select("id").maybeSingle();
      if (error) databaseError(error);
      if (!data) throw conflict();
    }
    return draft;
  }
  async image(id: string) {
    const { data, error } = await this.client.from("school_ranzen_images").select("*").eq("id", id).maybeSingle();
    if (error) databaseError(error);
    return data as ImageRecord | null;
  }
  async saveImage(record: ImageRecord) {
    const { error } = await this.client.from("school_ranzen_images").insert(record);
    if (error) databaseError(error);
  }
}
// Local preview uses the same PostgreSQL schema and CAS predicates, never hosted credentials.
export class LocalRanzenRepository implements RanzenRepository {
  constructor(private db: PGlite) {}
  async orderRpc(name: OrderRpc, args: Record<string, unknown>) { const keys=Object.keys(args); if(!keys.every(key=>/^p_[a-z_]+$/.test(key))) throw new RanzenError("Ungültiger Parameter."); try { const result=await this.db.query<{value:unknown}>(`select public.${name}(${keys.map((key,index)=>`${key} => $${index+1}`).join(",")}) as value`,Object.values(args).map(value=>value!==null&&typeof value==="object"?JSON.stringify(value):value)); return result.rows[0].value; } catch(error) { orderDatabaseError(error); } }
  async catalog() {
    const result = await this.db.query<CatalogRecord>("select revision, data, updated_at from school_ranzen_catalog where id = true");
    if (!result.rows[0]) databaseError(null);
    return catalogRecord(result.rows[0]);
  }
  async saveCatalog(revision: number, catalog: Catalog, actor: string) {
    const result = await this.db.query<CatalogRecord>(
      "update school_ranzen_catalog set revision = revision + 1, data = $1, updated_by = $2, updated_at = now() where id = true and revision = $3 returning revision, data, updated_at",
      [JSON.stringify(catalog), actor, revision],
    );
    if (!result.rows.length) throw conflict();
    return catalogRecord(result.rows[0]);
  }
  async listDrafts(workspace: string, owner: string) {
    const result = await this.db.query<{ data: Draft }>("select data from school_ranzen_drafts where workspace_hash = $1 and owner = $2 order by updated_at desc limit 100", [workspace, owner]);
    return result.rows.map(row => row.data);
  }
  async draft(id: string, workspace: string, owner: string) {
    const result = await this.db.query<{ data: Draft }>("select data from school_ranzen_drafts where id = $1 and workspace_hash = $2 and owner = $3", [id, workspace, owner]);
    return result.rows[0]?.data || null;
  }
  async saveDraft(previousRevision: number, draft: Draft, workspace: string, owner: string) {
    if (previousRevision === 0) {
      try {
        await this.db.query("insert into school_ranzen_drafts(id, workspace_hash, owner, revision, data, updated_at) values($1,$2,$3,$4,$5,$6)",
          [draft.id, workspace, owner, draft.revision, JSON.stringify(draft), draft.updatedAt]);
      } catch (error) { databaseError(error); }
    } else {
      const result = await this.db.query(
        "update school_ranzen_drafts set revision=$1, data=$2, updated_at=$3 where id=$4 and workspace_hash=$5 and owner=$6 and revision=$7 returning id",
        [draft.revision, JSON.stringify(draft), draft.updatedAt, draft.id, workspace, owner, previousRevision],
      );
      if (!result.rows.length) throw conflict();
    }
    return draft;
  }
  async image(id: string) {
    const result = await this.db.query<ImageRecord>("select * from school_ranzen_images where id=$1", [id]);
    return result.rows[0] || null;
  }
  async saveImage(record: ImageRecord) {
    await this.db.query("insert into school_ranzen_images(id,content_type,content_base64,created_by) values($1,$2,$3,$4)",
      [record.id, record.content_type, record.content_base64, record.created_by]);
  }
}
