-- Which model answered a chat message (set by the assistant function; null for other runs).
alter table public.runs add column if not exists model text;
