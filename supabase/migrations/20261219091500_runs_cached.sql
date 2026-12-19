-- Input tokens the service re-read from its short-term store at the reduced price (chat only).
alter table public.runs add column if not exists cached_tokens integer;
