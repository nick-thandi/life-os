-- Changes that need a yes before they happen: anything touching a routine, a protected entry,
-- another person's entry or the parents' time together. Carried out only when everyone in "needs" approves.
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  created_by text not null,
  kind text not null check (kind in ('move','add')),
  summary text not null,
  why text,
  cost text,
  facts jsonb not null default '[]'::jsonb,
  needs text[] not null,
  approvals jsonb not null default '{}'::jsonb,
  change jsonb not null,
  status text not null default 'open' check (status in ('open','done','rejected','failed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.proposals enable row level security;
revoke all on public.proposals from anon, authenticated;
