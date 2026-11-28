-- Feedback, step one: what people do to tickets (not useful, priority changes, sending to the other parent),
-- senders a person has muted, and product ideas. All deny-all to browsers; the feedback function is the only way in.
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id),
  kind text not null, sender text not null default '', title text not null default '',
  details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create index if not exists feedback_account_kind on public.feedback (account_id, kind, sender);
create table if not exists public.muted_senders (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id),
  sender text not null, created_at timestamptz not null default now(), unique (account_id, sender));
create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id),
  text text not null, status text not null default 'new', reply text not null default '',
  created_at timestamptz not null default now(), decided_at timestamptz);
alter table public.feedback enable row level security;
alter table public.muted_senders enable row level security;
alter table public.ideas enable row level security;
revoke all on public.feedback, public.muted_senders, public.ideas from anon, authenticated;
-- settings.house_rules holds the rules people wrote; settings.triage_extra_rules is compiled from it plus each person's mutes.
insert into public.settings (key, value) select 'house_rules', value from public.settings where key = 'triage_extra_rules' on conflict (key) do nothing;
