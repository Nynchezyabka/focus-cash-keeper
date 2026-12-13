-- No budget, report text, AI keys or bot token in this table. Capability and recipient consent only.
create table public.report_links (
 token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
 pair_hash text unique, pair_expires timestamptz,
 chat_id text, created_at timestamptz not null default now(),
 last_daily_day date, last_sent_at timestamptz
);
grant all on public.report_links to service_role;
revoke all on public.report_links from anon, authenticated;
alter table public.report_links enable row level security;
create index report_links_chat_idx on public.report_links(chat_id);
create index report_links_expires_idx on public.report_links(pair_expires) where chat_id is null;
-- This is idempotency, not a request-rate limit. Only server code can claim a daily report.
create function public.report_claim_daily(p_hash text, p_day date) returns text
language plpgsql security definer set search_path=public as $$
declare c text;
begin
 update report_links set last_daily_day=p_day
 where token_hash=p_hash and chat_id is not null
 and (last_daily_day is null or last_daily_day < p_day) returning chat_id into c;
 return c;
end $$;
revoke all on function public.report_claim_daily(text,date) from public,anon,authenticated;
grant execute on function public.report_claim_daily(text,date) to service_role;
