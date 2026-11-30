create table public.school_ranzen_mail (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.school_ranzen_orders(id),
  kind text not null check (kind in ('confirmation','pickup')),
  original boolean not null default true,
  mode text not null check (mode in ('preview','test','smtp')),
  status text not null check (status in ('preview','queued','processing','handed','failed','unknown','held')),
  recipient text not null,
  actor text not null,
  created_at timestamptz not null default now(),
  payment_at text not null,
  snapshot jsonb not null,
  content jsonb,
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  last_error text,
  provider_id text,
  lease_token uuid,
  leased_until timestamptz,
  attempt_started boolean not null default false,
  history jsonb not null default '[]',
  check (mode <> 'preview' or status in ('preview','held'))
);

create unique index school_ranzen_mail_original on public.school_ranzen_mail(order_id, kind) where original;
create index school_ranzen_mail_order on public.school_ranzen_mail(order_id, created_at);
create index school_ranzen_mail_work on public.school_ranzen_mail(mode, status, created_at) where status in ('queued','processing');
alter table public.school_ranzen_mail enable row level security;
revoke all on public.school_ranzen_mail from public, anon, authenticated, service_role;
grant select, insert, update on public.school_ranzen_mail to service_role;

create function public.ranzen_mail_valid(p_kind text, p_order jsonb, p_payment_at text)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select coalesce(p_order->>'paidAt' = p_payment_at and (
    p_kind = 'confirmation' or (
      not exists (
        select from jsonb_array_elements(p_order->'lines') as item(line)
        where least((line->>'pickup')::int, (line->>'quantity')::int - (line->>'issuedImmediate')::int) > (line->>'readyPickup')::int
      ) and exists (
        select from jsonb_array_elements(p_order->'lines') as item(line)
        where least((line->>'pickup')::int, (line->>'quantity')::int - (line->>'issuedImmediate')::int) > (line->>'issuedPickup')::int
      )
    )
  ), false);
$$;

create function public.ranzen_mail_watch_order()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  mode text := current_setting('ranzen.mail_mode', true);
  order_data jsonb := public.ranzen_order_lookup(new.id) - 'requestHash';
begin
  update public.school_ranzen_mail
    set status = 'held', last_error = 'Der Auftragsstand passt nicht mehr zur Nachricht.',
      history = history || jsonb_build_array(jsonb_build_object('action','held','at',now()))
    where order_id = new.id and status in ('preview','queued','failed')
      and not public.ranzen_mail_valid(kind, order_data, payment_at);

  if mode in ('preview','test','smtp') and old.management->'payment'->>'at' is null and order_data->>'paidAt' is not null then
    insert into public.school_ranzen_mail(order_id, kind, mode, status, recipient, actor, payment_at, snapshot)
      values(new.id, 'confirmation', mode, case mode when 'preview' then 'preview' else 'queued' end,
        order_data->'customer'->>'email', order_data->>'paidBy', order_data->>'paidAt', order_data)
      on conflict (order_id,kind) where original do nothing;
  end if;
  return new;
end;
$$;

create trigger ranzen_mail_watch_order after update of management on public.school_ranzen_orders
for each row execute function public.ranzen_mail_watch_order();

create function public.ranzen_order_apply_with_mail(
  p_id uuid, p_action_id uuid, p_revision integer, p_actor text, p_action jsonb, p_next jsonb, p_mode text
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform set_config('ranzen.mail_mode', p_mode, true);
  return public.ranzen_order_apply(p_id, p_action_id, p_revision, p_actor, p_action, p_next);
end;
$$;

create function public.ranzen_mail_list(p_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(mail) - 'lease_token' order by created_at desc, id), '[]'::jsonb)
  from public.school_ranzen_mail mail where order_id = p_id;
$$;

create function public.ranzen_mail_command(
  p_order_id uuid, p_kind text, p_command text, p_id uuid, p_action_id uuid, p_actor text, p_reason text, p_mode text
)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  order_data jsonb;
  mail public.school_ranzen_mail;
  log_entry jsonb := jsonb_build_object('action',p_command,'at',now(),'actor',p_actor,'reason',p_reason);
begin
  perform from public.school_ranzen_orders where id = p_order_id for update;
  if not found then return 'missing'; end if;
  order_data := public.ranzen_order_lookup(p_order_id) - 'requestHash';
  if p_command = 'notify' then
    if exists (select from public.school_ranzen_mail where order_id = p_order_id and kind = 'pickup' and original) then return 'ok'; end if;
    if p_kind <> 'pickup' or not public.ranzen_mail_valid('pickup', order_data, order_data->>'paidAt') then return 'invalid'; end if;
    insert into public.school_ranzen_mail(order_id, kind, mode, status, recipient, actor, payment_at, snapshot)
      values(p_order_id, 'pickup', p_mode, case p_mode when 'preview' then 'preview' else 'queued' end,
        order_data->'customer'->>'email', p_actor, order_data->>'paidAt', order_data);
    return 'ok';
  end if;

  select * into mail from public.school_ranzen_mail where id = p_id and order_id = p_order_id and kind = p_kind for update;
  if not found then return 'missing'; end if;
  if p_command = 'resend' then
    if exists (select from public.school_ranzen_mail where id = p_action_id and order_id = p_order_id and kind = p_kind
      and actor = p_actor and history->0->>'reason' = p_reason and history->0->>'source' = p_id::text and not original) then return 'ok'; end if;
    if mail.status not in ('handed','held') or mail.mode <> p_mode or length(p_reason) = 0
      or exists (select from public.school_ranzen_mail where order_id = p_order_id and kind = p_kind and status in ('queued','processing','unknown'))
      or not public.ranzen_mail_valid(p_kind, order_data, order_data->>'paidAt') then return 'invalid'; end if;
    insert into public.school_ranzen_mail(id, order_id, kind, mode, status, recipient, actor, payment_at, snapshot, original, history)
      values(p_action_id, p_order_id, p_kind, p_mode, case p_mode when 'preview' then 'preview' else 'queued' end,
        order_data->'customer'->>'email', p_actor, order_data->>'paidAt', order_data, false,
        jsonb_build_array(log_entry || jsonb_build_object('source',p_id))) on conflict (id) do nothing;
    if not found then return 'invalid'; end if;
  elsif p_command = 'retry' and mail.status = 'failed' and mail.mode = p_mode then
    if not public.ranzen_mail_valid(p_kind, order_data, mail.payment_at) then return 'invalid'; end if;
    update public.school_ranzen_mail set status = 'queued', last_error = null, history = history || jsonb_build_array(log_entry) where id = p_id;
  elsif p_command in ('resolveHanded','resolveFailed') and mail.status = 'unknown' and length(p_reason) > 0 then
    update public.school_ranzen_mail set status = case p_command when 'resolveHanded' then 'handed' else 'failed' end,
      last_error = case p_command when 'resolveHanded' then null else 'Nach Prüfung nicht angenommen.' end,
      history = history || jsonb_build_array(log_entry) where id = p_id;
  else return 'invalid';
  end if;
  return 'ok';
end;
$$;

create function public.ranzen_mail_claim(p_mode text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  mail public.school_ranzen_mail;
begin
  if p_mode not in ('smtp','test') then return null; end if;
  update public.school_ranzen_mail set status = 'unknown', last_error = 'Die Annahme durch den Versanddienst ist unklar.',
    lease_token = null, leased_until = null,
    history = history || jsonb_build_array(jsonb_build_object('action','unknown','at',now(),'reason','Verarbeitung unterbrochen'))
    where mode = p_mode and status = 'processing' and leased_until < now();
  select * into mail from public.school_ranzen_mail where mode = p_mode and status = 'queued'
    order by created_at,id limit 1 for update skip locked;
  if not found then return null; end if;
  update public.school_ranzen_mail set status = 'processing', lease_token = gen_random_uuid(), attempt_started = false,
    leased_until = now() + interval '3 minutes' where id = mail.id returning * into mail;
  return to_jsonb(mail);
end;
$$;

create function public.ranzen_mail_prepare(p_id uuid, p_token uuid, p_revision integer, p_content jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  order_data jsonb;
  mail public.school_ranzen_mail;
  order_id_value uuid;
begin
  select order_id into order_id_value from public.school_ranzen_mail where id = p_id;
  perform from public.school_ranzen_orders where id = order_id_value for update;
  select * into mail from public.school_ranzen_mail where id = p_id and status = 'processing'
    and lease_token = p_token and leased_until >= now() and not attempt_started for update;
  if not found then return 'lost'; end if;
  order_data := public.ranzen_order_lookup(order_id_value) - 'requestHash';
  if not public.ranzen_mail_valid(mail.kind, order_data, mail.payment_at) then
    update public.school_ranzen_mail set status = 'held', last_error = 'Der Auftragsstand passt nicht mehr zur Nachricht.',
      lease_token = null, leased_until = null, history = history || jsonb_build_array(jsonb_build_object('action','held','at',now())) where id = p_id;
    return 'held';
  end if;
  if (order_data->>'revision')::int <> p_revision then
    update public.school_ranzen_mail set status = 'queued', lease_token = null, leased_until = null where id = p_id;
    return 'changed';
  end if;
  update public.school_ranzen_mail set snapshot = order_data, content = p_content, attempt_started = true, attempts = attempts + 1, last_attempt_at = now(),
    history = history || jsonb_build_array(jsonb_build_object('action','attempt','at',now(),'number',attempts + 1)) where id = p_id;
  return 'send';
end;
$$;

create function public.ranzen_mail_finish(p_id uuid, p_token uuid, p_status text, p_error text, p_provider text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_status not in ('handed','failed','unknown') then return false; end if;
  update public.school_ranzen_mail set status = p_status, last_error = p_error, provider_id = p_provider,
    lease_token = null, leased_until = null, history = history ||
      jsonb_build_array(jsonb_build_object('action',p_status,'at',now(),'reason',p_error,'providerId',p_provider))
    where id = p_id and status = 'processing' and lease_token = p_token and leased_until >= now() and attempt_started;
  return found;
end;
$$;

revoke all on function public.ranzen_mail_valid(text,jsonb,text), public.ranzen_mail_watch_order(),
  public.ranzen_order_apply_with_mail(uuid,uuid,integer,text,jsonb,jsonb,text), public.ranzen_mail_list(uuid),
  public.ranzen_mail_command(uuid,text,text,uuid,uuid,text,text,text), public.ranzen_mail_claim(text),
  public.ranzen_mail_prepare(uuid,uuid,integer,jsonb), public.ranzen_mail_finish(uuid,uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.ranzen_mail_valid(text,jsonb,text), public.ranzen_mail_watch_order(),
  public.ranzen_order_apply_with_mail(uuid,uuid,integer,text,jsonb,jsonb,text), public.ranzen_mail_list(uuid),
  public.ranzen_mail_command(uuid,text,text,uuid,uuid,text,text,text), public.ranzen_mail_claim(text),
  public.ranzen_mail_prepare(uuid,uuid,integer,jsonb), public.ranzen_mail_finish(uuid,uuid,text,text,text)
  to service_role;
