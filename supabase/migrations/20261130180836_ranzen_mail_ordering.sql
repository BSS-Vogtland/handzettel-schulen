create function public.ranzen_mail_pickup_unblocked(p_order_id uuid, p_mode text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select not exists (
    select from public.school_ranzen_mail
    where order_id = p_order_id and mode = p_mode and kind = 'confirmation'
      and status in ('queued', 'processing', 'failed', 'unknown')
  );
$$;
revoke all on function public.ranzen_mail_pickup_unblocked(uuid,text) from public, anon, authenticated;
grant execute on function public.ranzen_mail_pickup_unblocked(uuid,text) to service_role;

create or replace function public.ranzen_mail_claim(p_mode text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  mail public.school_ranzen_mail;
begin
  if p_mode not in ('smtp','test') then return null; end if;
  update public.school_ranzen_mail set status = 'unknown', last_error = 'Die Annahme durch den Versanddienst ist unklar.',
    lease_token = null, leased_until = null,
    history = history || jsonb_build_array(jsonb_build_object('action','unknown','at',now(),'reason','Verarbeitung unterbrochen'))
    where mode = p_mode and status = 'processing' and leased_until < now();
  select queued.* into mail from public.school_ranzen_mail queued
    where queued.mode = p_mode and queued.status = 'queued'
      and (queued.kind <> 'pickup' or public.ranzen_mail_pickup_unblocked(queued.order_id, queued.mode))
    order by created_at,id limit 1 for update skip locked;
  if not found then return null; end if;
  update public.school_ranzen_mail set status = 'processing', lease_token = gen_random_uuid(), attempt_started = false,
    leased_until = now() + interval '3 minutes' where id = mail.id returning * into mail;
  return to_jsonb(mail);
end;
$$;

create or replace function public.ranzen_mail_prepare(p_id uuid, p_token uuid, p_revision integer, p_content jsonb)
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
  if (order_data->>'revision')::int <> p_revision or
     (mail.kind = 'pickup' and not public.ranzen_mail_pickup_unblocked(mail.order_id, mail.mode)) then
    update public.school_ranzen_mail set status = 'queued', lease_token = null, leased_until = null where id = p_id;
    return 'changed';
  end if;
  update public.school_ranzen_mail set snapshot = order_data, content = p_content, attempt_started = true, attempts = attempts + 1, last_attempt_at = now(),
    history = history || jsonb_build_array(jsonb_build_object('action','attempt','at',now(),'number',attempts + 1)) where id = p_id;
  return 'send';
end;
$$;

create or replace function public.ranzen_mail_claim_acceptance(p_order_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  selected public.school_ranzen_mail;
begin
  update public.school_ranzen_mail mail
  set status = 'unknown', last_error = 'Die Annahme durch den Versanddienst ist unklar.',
    lease_token = null, leased_until = null,
    history = history || jsonb_build_array(jsonb_build_object('action','unknown','at',now(),'reason','Verarbeitung unterbrochen'))
  from public.school_ranzen_smtp_acceptance allowed
  where mail.id = allowed.event_id and mail.kind = allowed.kind and mail.order_id = p_order_id
    and mail.mode = 'smtp' and mail.status = 'processing' and mail.leased_until < now();

  select mail.* into selected
  from public.school_ranzen_mail mail join public.school_ranzen_smtp_acceptance allowed
    on mail.id = allowed.event_id and mail.kind = allowed.kind
  where mail.order_id = p_order_id and mail.recipient = 'kontakt@bss-vogtland.de'
    and mail.original and mail.mode = 'smtp' and mail.status = 'queued' and mail.attempts = 0
    and (mail.kind <> 'pickup' or public.ranzen_mail_pickup_unblocked(mail.order_id, mail.mode))
  order by mail.created_at, mail.id limit 1 for update of mail skip locked;
  if not found then return null; end if;
  update public.school_ranzen_mail set status = 'processing', lease_token = gen_random_uuid(), attempt_started = false,
    leased_until = now() + interval '3 minutes' where id = selected.id returning * into selected;
  return to_jsonb(selected);
end;
$$;
