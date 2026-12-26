-- Auto e interventi di ogni utente. Una riga per elemento; le foto stanno nello storage.
create table public.items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  kind text not null check (kind in ('cars', 'records')),
  data jsonb not null default '{}' check (octet_length(data::text) < 60000),
  deleted boolean not null default false,
  updated bigint not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index items_pull on public.items (user_id, synced_at, id);

-- Vince la modifica piu' recente: una copia vecchia non sovrascrive mai una nuova.
create function public.items_latest_wins() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated < old.updated then return null; end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;
create trigger items_latest_wins before insert or update on public.items
  for each row execute function public.items_latest_wins();

create table public.push_subs (
  endpoint text primary key check (endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  smart boolean not null default false
);
create index push_subs_user on public.push_subs (user_id);

-- Avvisi gia' inviati, per non ripeterli. Usata solo dal server.
create table public.notices (
  endpoint text not null references public.push_subs(endpoint) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (endpoint, key)
);

alter table public.items enable row level security;
alter table public.push_subs enable row level security;
alter table public.notices enable row level security;
create policy "solo i propri dati" on public.items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "solo i propri dispositivi" on public.push_subs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.items, public.push_subs, public.notices from anon, authenticated;
grant select, insert, update on public.items to authenticated;
grant select, insert, update, delete on public.push_subs to authenticated;
grant all on public.items, public.push_subs, public.notices to service_role;

-- Cancellazione dell'account richiesta dall'utente.
create function public.delete_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- Foto delle fatture: archivio privato, una cartella per utente.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('fatture', 'fatture', false, 5242880, array['image/jpeg']);
create policy "solo le proprie foto" on storage.objects for all to authenticated
  using (bucket_id = 'fatture' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'fatture' and (storage.foldername(name))[1] = (select auth.uid())::text);
