create table public.school_ranzen_orders (
 id uuid primary key default gen_random_uuid(),
 completion_id uuid not null unique,
 order_no bigint generated always as identity unique,
 created_at timestamptz not null default now(),
 created_by text not null check(length(created_by)>0),
 request_hash text not null check(length(request_hash)=64),
 data jsonb not null check(jsonb_typeof(data->'lines')='array' and jsonb_array_length(data->'lines')>0 and (data->>'totalCents')::bigint>0 and data->'paidAt'='null'::jsonb)
);
alter table public.school_ranzen_orders enable row level security;
revoke all on public.school_ranzen_orders from public,anon,authenticated,service_role;
grant select,insert on public.school_ranzen_orders to service_role;
grant usage,select on sequence public.school_ranzen_orders_order_no_seq to service_role;
create function public.ranzen_order_lookup(p_id uuid) returns jsonb language sql stable security invoker set search_path=public as $$
 select data || jsonb_build_object('id',id,'completionId',completion_id,'number','RZ-'||lpad(order_no::text,greatest(8,length(order_no::text)),'0'),'createdAt',created_at,'createdBy',created_by,'requestHash',request_hash) from public.school_ranzen_orders where id=p_id or completion_id=p_id;
$$;
create function public.ranzen_order_list() returns jsonb language sql stable security invoker set search_path=public as $$
 select coalesce(jsonb_agg(value order by ordinal desc),'[]'::jsonb) from (select order_no ordinal,public.ranzen_order_lookup(id) value from public.school_ranzen_orders order by order_no desc limit 200) items;
$$;
create function public.ranzen_order_create(p_id uuid,p_owner text,p_hash text,p_revision integer,p_data jsonb) returns jsonb language plpgsql security invoker set search_path=public as $$
declare previous public.school_ranzen_orders; current_revision integer; created uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into previous from public.school_ranzen_orders where completion_id=p_id;
 if found then
  if previous.request_hash<>p_hash or previous.created_by<>p_owner then raise exception 'Abschluss-ID bereits mit anderen Nutzdaten verwendet'; end if;
  return public.ranzen_order_lookup(previous.id);
 end if;
 select revision into current_revision from public.school_ranzen_catalog where id=true for share;
 if current_revision is distinct from p_revision then raise exception 'Katalog geändert. Abschluss erneut prüfen'; end if;
 insert into public.school_ranzen_orders(completion_id,created_by,request_hash,data) values(p_id,p_owner,p_hash,p_data) returning id into created;
 return public.ranzen_order_lookup(created);
end;
$$;
revoke all on function public.ranzen_order_lookup(uuid),public.ranzen_order_list(),public.ranzen_order_create(uuid,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.ranzen_order_lookup(uuid),public.ranzen_order_list(),public.ranzen_order_create(uuid,text,text,integer,jsonb) to service_role;
