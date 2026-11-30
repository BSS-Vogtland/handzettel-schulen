-- Additive first-stage Ranzen catalogue and drafts.
-- No foreign keys, triggers or writes into school_products, requests, invoices, payments or mail tables.
-- Aggregate catalogue + optimistic revision allows one atomic validation of SKU uniqueness,
-- model/design availability and accessory links without partially committed edits.
create table public.school_ranzen_catalog (
  id boolean primary key default true check (id),
  revision integer not null default 0 check (revision >= 0),
  data jsonb not null check (
    data->>'schemaVersion' = '1'
    and jsonb_typeof(data->'brands') = 'array'
    and jsonb_typeof(data->'models') = 'array'
    and jsonb_typeof(data->'products') = 'array'
  ),
  updated_at timestamptz not null default now(),
  updated_by text not null default 'migration'
);
insert into public.school_ranzen_catalog(id, data)
values(true, '{"schemaVersion":1,"brands":[],"models":[],"products":[],"excludedImports":[]}');

create table public.school_ranzen_drafts (
  id uuid primary key,
  workspace_hash text not null check (workspace_hash ~ '^[a-f0-9]{64}$'),
  owner text not null check (char_length(owner) between 1 and 240),
  revision integer not null check (revision > 0),
  data jsonb not null check (
    data->>'status' = 'draft'
    and jsonb_typeof(data->'lines') = 'array'
    and jsonb_array_length(data->'lines') <= 100
    and (data->>'id')::uuid = id
    and (data->>'revision')::integer = revision
  ),
  updated_at timestamptz not null default now()
);
create index school_ranzen_drafts_workspace_updated
  on public.school_ranzen_drafts(workspace_hash, owner, updated_at desc);

create table public.school_ranzen_images (
  id uuid primary key,
  content_type text not null check (content_type = 'image/webp'),
  content_base64 text not null check (char_length(content_base64) between 1 and 2800000),
  created_by text not null,
  created_at timestamptz not null default now()
);

alter table public.school_ranzen_catalog enable row level security;
alter table public.school_ranzen_drafts enable row level security;
alter table public.school_ranzen_images enable row level security;
revoke all on public.school_ranzen_catalog, public.school_ranzen_drafts, public.school_ranzen_images from public, anon, authenticated;
revoke all on public.school_ranzen_catalog, public.school_ranzen_drafts, public.school_ranzen_images from service_role;
grant select, update on public.school_ranzen_catalog to service_role;
grant select, insert, update on public.school_ranzen_drafts to service_role;
grant select, insert on public.school_ranzen_images to service_role;
comment on table public.school_ranzen_catalog is 'Separate Ranzen/Messe catalogue. Revision CAS; no school-shop checkout integration.';
comment on table public.school_ranzen_drafts is 'Authenticated workspace-scoped drafts with immutable line snapshots; no orders, payments or email events.';
