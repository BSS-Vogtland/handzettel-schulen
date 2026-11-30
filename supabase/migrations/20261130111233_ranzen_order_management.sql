alter table public.school_ranzen_orders
  add column revision integer not null default 0 check (revision >= 0),
  add column management jsonb not null default '{}'::jsonb;

create table public.school_ranzen_order_actions (
  id uuid primary key,
  order_id uuid not null references public.school_ranzen_orders(id),
  revision integer not null check (revision > 0),
  actor text not null check (length(actor) > 0),
  recorded_at timestamptz not null default now(),
  action jsonb not null,
  before_state jsonb not null,
  after_state jsonb not null,
  unique (order_id, revision)
);

alter table public.school_ranzen_order_actions enable row level security;
revoke all on public.school_ranzen_order_actions from public, anon, authenticated, service_role;
grant select, insert on public.school_ranzen_order_actions to service_role;
grant update (revision, management) on public.school_ranzen_orders to service_role;

create or replace function public.ranzen_order_lookup(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select data || jsonb_build_object(
    'id', id, 'completionId', completion_id,
    'number', 'RZ-' || lpad(order_no::text, greatest(8, length(order_no::text)), '0'),
    'createdAt', created_at, 'createdBy', created_by, 'requestHash', request_hash,
    'revision', revision, 'paidAt', management->'payment'->'at', 'paidBy', management->'payment'->'actor',
    'payment', management->'payment',
    'lines', (select jsonb_agg(item.line || coalesce(management->'quantities'->(item.line->>'lineId'), '{}'::jsonb) order by item.ordinal)
              from jsonb_array_elements(data->'lines') with ordinality as item(line, ordinal))
  )
  from public.school_ranzen_orders
  where id = p_id or completion_id = p_id
  order by (id = p_id) desc
  limit 1;
$$;

create function public.ranzen_order_search(p_query text, p_filter text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(public.ranzen_order_lookup(id) order by order_no desc), '[]'::jsonb)
  from (
    select id, order_no from public.school_ranzen_orders
    where (p_query = ''
       or strpos(lower(data->'customer'->>'name'), lower(p_query)) > 0
       or strpos(lower('RZ-' || lpad(order_no::text, greatest(8, length(order_no::text)), '0')), lower(p_query)) > 0)
      and case p_filter
        when 'unpaid' then management->>'payment' is null
        when 'paid' then management->>'payment' is not null
        when 'outstanding' then management->>'complete' is distinct from 'true'
        when 'ready' then management->>'pickupReady' = 'true'
        when 'complete' then management->>'complete' = 'true'
        else true
      end
    order by order_no desc limit 200
  ) as matching;
$$;

create function public.ranzen_order_history(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'revision', revision, 'actor', actor, 'at', recorded_at, 'action', action->'operation',
    'before', before_state, 'after', after_state
  ) order by revision desc), '[]'::jsonb)
  from public.school_ranzen_order_actions where order_id = p_id;
$$;

create function public.ranzen_order_apply(
  p_id uuid, p_action_id uuid, p_revision integer, p_actor text, p_action jsonb, p_next jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_order public.school_ranzen_orders;
  previous_action public.school_ranzen_order_actions;
  fingerprint jsonb := jsonb_build_object('revision', p_revision, 'operation', p_action);
begin
  select * into current_order from public.school_ranzen_orders where id = p_id for update;
  if not found then return jsonb_build_object('result', 'missing'); end if;

  select * into previous_action from public.school_ranzen_order_actions where id = p_action_id;
  if found then
    if previous_action.order_id <> p_id or previous_action.actor <> p_actor or previous_action.action <> fingerprint then
      return jsonb_build_object('result', 'id_conflict');
    end if;
    return jsonb_build_object('result', 'ok', 'order', public.ranzen_order_lookup(p_id));
  end if;

  if current_order.revision <> p_revision or p_next is null then
    return jsonb_build_object('result', 'stale', 'order', public.ranzen_order_lookup(p_id));
  end if;

  insert into public.school_ranzen_order_actions (id, order_id, revision, actor, action, before_state, after_state)
    values (p_action_id, p_id, p_revision + 1, p_actor, fingerprint, current_order.management, p_next)
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('result', 'id_conflict'); end if;

  update public.school_ranzen_orders set revision = p_revision + 1, management = p_next where id = p_id;
  return jsonb_build_object('result', 'ok', 'order', public.ranzen_order_lookup(p_id));
end;
$$;

revoke all on function public.ranzen_order_search(text, text), public.ranzen_order_history(uuid),
  public.ranzen_order_apply(uuid, uuid, integer, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ranzen_order_search(text, text), public.ranzen_order_history(uuid),
  public.ranzen_order_apply(uuid, uuid, integer, text, jsonb, jsonb) to service_role;
