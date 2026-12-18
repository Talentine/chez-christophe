-- « Paul prépare ma démo » (17/12/2026, décision de Paul après l'audit) :
-- à l'étape photos de l'inscription, un commerçant qui n'a pas ses photos peut laisser son téléphone
-- (et un lien Google / Instagram / Facebook / site) pour que Paul monte la démo à la main et le rappelle.
-- Chaque demande déclenche un SMS + e-mail à Paul (fonction alerte-demo, action demande_id).

create table if not exists public.demandes_demo_paul (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text check (email is null or length(email) <= 200),
  telephone text not null check (length(telephone) between 6 and 30),
  nom_boutique text check (nom_boutique is null or length(nom_boutique) <= 120),
  business_type text check (business_type is null or length(business_type) <= 40),
  ville text check (ville is null or length(ville) <= 120),
  lien text check (lien is null or length(lien) <= 500),
  message text check (message is null or length(message) <= 1000),
  statut text not null default 'a_faire' check (statut in ('a_faire', 'en_cours', 'fait', 'abandon')),
  alerte text
);

alter table public.demandes_demo_paul enable row level security;

-- Un visiteur peut seulement déposer une demande (ni lire, ni modifier).
drop policy if exists demandes_demo_paul_insert_anon on public.demandes_demo_paul;
create policy demandes_demo_paul_insert_anon on public.demandes_demo_paul
  for insert to anon, authenticated
  with check (statut = 'a_faire' and alerte is null);

-- Lecture et suivi : admins seulement.
drop policy if exists demandes_demo_paul_admin on public.demandes_demo_paul;
create policy demandes_demo_paul_admin on public.demandes_demo_paul
  for all to authenticated
  using (exists (select 1 from public.roles_utilisateurs r where r.user_id = auth.uid() and r.role = 'admin'))
  with check (exists (select 1 from public.roles_utilisateurs r where r.user_id = auth.uid() and r.role = 'admin'));

grant insert on public.demandes_demo_paul to anon, authenticated;
grant select, update, delete on public.demandes_demo_paul to authenticated;

-- Garde-fou anti-abus : 5 demandes par heure au plus pour un même téléphone, 30 par heure au total.
create or replace function public.demandes_demo_paul_limite()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if (select count(*) from public.demandes_demo_paul
      where telephone = new.telephone and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.demandes_demo_paul where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Trop de demandes, réessayez plus tard.';
  end if;
  return new;
end $$;

drop trigger if exists demandes_demo_paul_limite on public.demandes_demo_paul;
create trigger demandes_demo_paul_limite before insert on public.demandes_demo_paul
  for each row execute function public.demandes_demo_paul_limite();

-- Alerte à Paul (même canal que les nouvelles démos).
create or replace function public.alerte_demande_demo_paul()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  begin
    perform net.http_post(
      url := 'https://epvdzhzwfmtnioedyfgm.supabase.co/functions/v1/alerte-demo',
      body := jsonb_build_object('demande_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-surveillance-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'surveillance_secret')),
      timeout_milliseconds := 15000);
  exception when others then
    raise warning 'alerte_demande_demo_paul: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists zz_alerte_demande_demo_paul on public.demandes_demo_paul;
create trigger zz_alerte_demande_demo_paul after insert on public.demandes_demo_paul
  for each row execute function public.alerte_demande_demo_paul();

revoke execute on function public.demandes_demo_paul_limite() from public, anon, authenticated;
revoke execute on function public.alerte_demande_demo_paul() from public, anon, authenticated;
