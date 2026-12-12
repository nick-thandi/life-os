-- Life OS failure alert. Every 15 minutes: look for signs that the background work has stopped,
-- and queue one notification a day per problem for Dad (the push function sends the queue).
create or replace function public.health_check(p_dry boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_dad uuid; v_day date := (now() at time zone 'Europe/London')::date;
  v_enabled boolean; v_last timestamptz; v_n int; v_bad int; v_all int;
  r record; probs jsonb := '[]'::jsonb; p jsonb; v_rows int;
  fmt text := 'Dy DD Mon HH24:MI';
begin
  select id into v_dad from accounts where label = 'dad' and active limit 1;
  select coalesce((value #>> '{}')::boolean, false) into v_enabled from settings where key = 'brain_enabled';
  if not coalesce(v_enabled, false) then return jsonb_build_object('skipped', 'brain switched off'); end if;

  -- 1. The brain has stopped running.
  select max(started_at) into v_last from runs;
  if v_last is null or v_last < now() - interval '60 minutes' then
    probs := probs || jsonb_build_object('key', 'brain_silent', 'text', 'The brain has not run since ' || coalesce(to_char(v_last at time zone 'Europe/London', fmt), 'ever') || '. New email and spoken jobs are not being picked up.');
  else
    -- 2. It runs, but every recent run failed.
    select count(*), count(*) filter (where error is not null) into v_all, v_bad from (select error from runs order by started_at desc limit 6) x;
    if v_all = 6 and v_bad = 6 then
      probs := probs || jsonb_build_object('key', 'brain_errors', 'text', 'The brain''s last six runs all failed. New email and spoken jobs are not being handled.');
    end if;
  end if;

  -- 3. An Outlook mailbox has not been read for an hour.
  for r in select email, last_ok_at from ms_accounts where active and (last_ok_at is null or last_ok_at < now() - interval '60 minutes') loop
    probs := probs || jsonb_build_object('key', 'outlook_' || split_part(r.email, '@', 1), 'text', 'The Outlook mailbox ' || split_part(r.email, '@', 1) || ' has not been read since ' || coalesce(to_char(r.last_ok_at at time zone 'Europe/London', fmt), 'it was connected') || '. It may need connecting again.');
  end loop;

  -- 4. A schedule keeps failing to start.
  for r in select j.jobname, count(*) c from cron.job_run_details d join cron.job j using (jobid)
           where d.start_time > now() - interval '60 minutes' and d.status = 'failed' group by 1 having count(*) >= 6 loop
    probs := probs || jsonb_build_object('key', 'cron_' || r.jobname, 'text', 'The schedule ' || r.jobname || ' failed ' || r.c || ' times in the last hour.');
  end loop;

  -- 5. Most calls to the Life OS functions are being refused or timing out.
  select count(*), count(*) filter (where status_code is null or status_code >= 400 or timed_out) into v_all, v_bad
    from net._http_response where created > now() - interval '60 minutes';
  if v_bad >= 6 and v_bad * 2 > v_all then
    probs := probs || jsonb_build_object('key', 'calls_failing', 'text', v_bad || ' of the last ' || v_all || ' background calls failed in the last hour (email reading, notifications or the overnight mover).');
  end if;

  if p_dry or v_dad is null then return jsonb_build_object('problems', probs, 'sent', 0); end if;
  v_n := 0;
  for p in select * from jsonb_array_elements(probs) loop
    insert into push_log (account_id, kind, day, ref, sent_at) values (v_dad, 'health', v_day, p ->> 'key', now()) on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      insert into push_queue (account_id, title, body, url) values (v_dad, 'Life OS has a problem', left(p ->> 'text', 220), 'https://nick-thandi.github.io/life-os/activity.html');
      insert into actions (account_id, kind, summary, details) values (v_dad, 'noted', 'Health check: ' || left(p ->> 'text', 200), jsonb_build_object('source', 'health_check', 'key', p ->> 'key'));
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('problems', probs, 'sent', v_n);
end $$;
revoke all on function public.health_check(boolean) from public, anon, authenticated;
select cron.unschedule('life-os-health') where exists (select 1 from cron.job where jobname = 'life-os-health');
select cron.schedule('life-os-health', '6-59/15 * * * *', $c$select public.health_check();$c$);
