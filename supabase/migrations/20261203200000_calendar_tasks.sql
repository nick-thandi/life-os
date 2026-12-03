-- Calendar tasks: one-off things Life OS puts on the calendar, each with a tick, chased until done.
create table if not exists public.cal_tasks (
  id uuid primary key default gen_random_uuid(),
  owner text not null check (owner in ('dad','mum')),
  title text not null,
  minutes int not null default 15,
  calendar_id text not null,
  event_id text,
  slot_start timestamptz,
  slot_end timestamptz,
  due_at timestamptz,
  status text not null default 'open' check (status in ('open','done','dropped')),
  moves int not null default 0,
  moved_from timestamptz,
  last_moved_at timestamptz,
  escalated boolean not null default false,
  escalated_reason text,
  source text,
  link text,
  note text,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists cal_tasks_open on public.cal_tasks (status, slot_end);
alter table public.cal_tasks enable row level security;
revoke all on public.cal_tasks from anon, authenticated;

-- Notifications waiting to be sent by the push function.
create table if not exists public.push_queue (
  id bigint generated always as identity primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null,
  body text not null,
  url text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon, authenticated;

-- What automatic placement must never overlap (matched against entry titles). Editable without a deploy.
insert into public.settings(key, value) values
  ('protected_patterns', '["evening together","date night","bedtime","straight to bed","bath","shower","story","lights out","wind-down","football"]'::jsonb)
on conflict (key) do nothing;

create or replace function public.call_daily() returns void
language plpgsql security definer set search_path to 'public','extensions','vault','net' as $$
declare v_key text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'anon_key' limit 1;
  perform net.http_post(
    url := 'https://dxvzirwrgivwlfbvzcdp.supabase.co/functions/v1/daily',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{"tick":true}'::jsonb, timeout_milliseconds := 120000);
end $$;
revoke all on function public.call_daily() from public, anon, authenticated;
select cron.schedule('life-os-daily', '4-59/5 * * * *', 'select public.call_daily();');
