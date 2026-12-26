-- Letture AI: ogni lettura costa, quindi al massimo 5 al giorno e 20 in 30 giorni per utente.
create table public.readings (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index readings_user on public.readings (user_id, at);
alter table public.readings enable row level security;
revoke all on public.readings from anon, authenticated;
grant all on public.readings to service_role;

-- Prenota una lettura; restituisce null se il limite e' raggiunto.
create function public.take_reading(uid uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare n_day int; n_month int; r bigint;
begin
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select count(*) filter (where at > now() - interval '1 day'), count(*) into n_day, n_month
    from public.readings where user_id = uid and at > now() - interval '30 days';
  if n_day >= 5 or n_month >= 20 then return null; end if;
  insert into public.readings (user_id) values (uid) returning id into r;
  return r;
end $$;
revoke all on function public.take_reading(uuid) from public, anon, authenticated;
grant execute on function public.take_reading(uuid) to service_role;

-- L'archivio accetta anche i preventivi in PDF.
update storage.buckets set allowed_mime_types = array['image/jpeg', 'application/pdf'] where id = 'fatture';
