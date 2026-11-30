-- Apply only to the explicitly verified handzettel-schulen-staging database.
create extension if not exists http with schema extensions;
create schema if not exists ranzen_staging_audit;
revoke all on schema ranzen_staging_audit from public, anon, authenticated, service_role;

create table if not exists ranzen_staging_audit.mail_cron_requests (
  request_id bigint generated always as identity primary key,
  job_id bigint not null,
  backend_pid integer not null,
  requested_at timestamptz not null,
  finished_at timestamptz not null default clock_timestamp(),
  window_start timestamptz not null,
  http_status integer,
  content_type text,
  worker_body jsonb,
  vercel_request_id text,
  error_state text
);

create or replace function ranzen_staging_audit.run_mail_probe(window_start timestamptz)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  job bigint;
  requests integer;
  bypass text;
  bearer text;
  request_id bigint;
  requested_at timestamptz;
  response extensions.http_response;
  worker_body jsonb;
  vercel_id text;
  error_state text;
begin
  perform pg_advisory_xact_lock(hashtext('ranzen-staging-mail-preview-smoke'));
  select jobid into job from cron.job where jobname = 'ranzen-staging-mail-preview-smoke' and active;
  if job is null then return null; end if;

  select count(*) into requests from ranzen_staging_audit.mail_cron_requests r where r.window_start = run_mail_probe.window_start;
  if requests >= 2 or clock_timestamp() > window_start + interval '5 minutes' then
    perform cron.alter_job(job, active := false);
    return null;
  end if;

  select decrypted_secret into strict bypass from vault.decrypted_secrets where name = 'ranzen_staging_probe_vercel';
  select decrypted_secret into strict bearer from vault.decrypted_secrets where name = 'ranzen_staging_probe_bearer';
  perform set_config('http.curlopt_timeout_ms', '20000', true);
  requested_at := clock_timestamp();
  begin
    response := extensions.http((
      'GET', 'https://handzettel-schulen-git-preview-ranzenmesse-hosted-marius7.vercel.app/api/cron/ranzen-mail',
      array[extensions.http_header('x-vercel-protection-bypass', bypass), extensions.http_header('Authorization', 'Bearer ' || bearer)],
      null, null
    )::extensions.http_request);
    if response.status = 200 and response.content_type like 'application/json%' and
       response.content::jsonb = '{"mode":"preview","outcomes":[]}'::jsonb then
      worker_body := response.content::jsonb;
    end if;
    select value into vercel_id from unnest(response.headers) where lower(field) = 'x-vercel-id' limit 1;
  exception when others then
    error_state := sqlstate;
  end;
  insert into ranzen_staging_audit.mail_cron_requests(job_id, backend_pid, window_start, requested_at,
    http_status, content_type, worker_body, vercel_request_id, error_state)
  values (job, pg_backend_pid(), window_start, requested_at, response.status, response.content_type, worker_body, vercel_id, error_state)
  returning mail_cron_requests.request_id into request_id;

  if requests = 1 then perform cron.alter_job(job, active := false); end if;
  return request_id;
end;
$$;
revoke all on function ranzen_staging_audit.run_mail_probe(timestamptz) from public, anon, authenticated, service_role;

-- Activation, after staging Vault provisioning and an authorization check:
-- select cron.schedule('ranzen-staging-mail-preview-smoke', '* * * * *',
--   format('select ranzen_staging_audit.run_mail_probe(%L::timestamptz);', clock_timestamp()))
-- where not exists (select 1 from cron.job where jobname = 'ranzen-staging-mail-preview-smoke' and active);
--
-- Deactivation:
-- select cron.alter_job(jobid, active := false)
-- from cron.job where jobname = 'ranzen-staging-mail-preview-smoke' and active;
