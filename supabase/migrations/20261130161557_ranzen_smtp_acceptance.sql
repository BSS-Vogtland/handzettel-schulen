create table public.school_ranzen_smtp_acceptance (
  event_id uuid primary key references public.school_ranzen_mail(id),
  kind text not null unique check (kind in ('confirmation', 'pickup'))
);

alter table public.school_ranzen_smtp_acceptance enable row level security;
revoke all on public.school_ranzen_smtp_acceptance from public, anon, authenticated, service_role;
grant select on public.school_ranzen_smtp_acceptance to service_role;

create function public.ranzen_mail_claim_acceptance(p_order_id uuid)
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
  order by mail.created_at, mail.id limit 1 for update of mail skip locked;
  if not found then return null; end if;
  update public.school_ranzen_mail set status = 'processing', lease_token = gen_random_uuid(), attempt_started = false,
    leased_until = now() + interval '3 minutes' where id = selected.id returning * into selected;
  return to_jsonb(selected);
end;
$$;

revoke all on function public.ranzen_mail_claim_acceptance(uuid) from public, anon, authenticated;
grant execute on function public.ranzen_mail_claim_acceptance(uuid) to service_role;
