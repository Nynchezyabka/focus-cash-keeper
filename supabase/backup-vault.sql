-- Encrypted recovery backups, independent from device sync. No plaintext or recovery code.
create table if not exists public.backup_vaults (
 id text primary key, token_hash text not null, blob text not null,
 rev bigint not null default 1, updated_at timestamptz not null default now()
);
grant all on public.backup_vaults to service_role;
revoke all on public.backup_vaults from anon, authenticated;
alter table public.backup_vaults enable row level security;
create table if not exists public.backup_days (
 vault_id text not null references public.backup_vaults(id) on delete cascade,
 day date not null, blob text not null, saved_at timestamptz not null default now(),
 primary key(vault_id, day)
);
grant all on public.backup_days to service_role;
revoke all on public.backup_days from anon, authenticated;
alter table public.backup_days enable row level security;
create or replace function public.backup_push(p_id text, p_token text, p_blob text, p_rev bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r backup_vaults%rowtype; h text;
begin
 if p_id is null or p_id !~ '^[a-f0-9]{64}$' or p_token is null or p_token !~ '^[a-f0-9]{64}$'
 or p_blob is null or length(p_blob) < 40 or length(p_blob) > 3000000 or p_rev is null or p_rev < 0 then raise exception 'invalid-backup'; end if;
 h := encode(extensions.digest(p_token, 'sha256'), 'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_id, 0));
 select * into r from backup_vaults where id = p_id for update;
 if not found then
  if p_rev <> 0 then raise exception 'backup-missing'; end if;
  if (select count(*) from backup_vaults) >= 2000 then raise exception 'backup-full'; end if;
  insert into backup_vaults(id,token_hash,blob) values(p_id,h,p_blob);
 else
  if r.token_hash <> h then raise exception 'no-access'; end if;
  if r.rev <> p_rev then raise exception 'backup-conflict'; end if;
  update backup_vaults set blob=p_blob,rev=rev+1,updated_at=now() where id=p_id;
 end if;
 insert into backup_days(vault_id,day,blob) values(p_id,current_date,p_blob) on conflict do nothing;
 delete from backup_days where vault_id=p_id and day < current_date - 30;
 return coalesce(r.rev,0)+1;
end $$;
create or replace function public.backup_pull(p_id text, p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r backup_vaults%rowtype;
begin
 if p_id is null or p_id !~ '^[a-f0-9]{64}$' or p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'invalid-backup'; end if;
 select * into r from backup_vaults where id=p_id and token_hash=encode(extensions.digest(p_token,'sha256'),'hex');
 if not found then return null; end if;
 return jsonb_build_object('rev',r.rev,'copies',
 jsonb_build_array(jsonb_build_object('blob',r.blob,'savedAt',r.updated_at)) ||
 coalesce((select jsonb_agg(jsonb_build_object('blob',d.blob,'savedAt',d.saved_at) order by d.day desc)
 from (select blob,saved_at,day from backup_days where vault_id=p_id order by day desc limit 31) d),'[]'::jsonb));
end $$;
revoke execute on function public.backup_push(text,text,text,bigint),public.backup_pull(text,text) from public;
grant execute on function public.backup_push(text,text,text,bigint),public.backup_pull(text,text) to anon,authenticated;
