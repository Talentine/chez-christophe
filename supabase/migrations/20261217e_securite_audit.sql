-- Corrections de l'audit de sécurité du 17/12/2026 (points 1 à 7 validés par Paul).
-- Aucune donnée existante n'est modifiée : vérifié le 17/12, aucune ligne de ces tables ne contient < ou >.

-- 1. XSS stocké : les textes saisis par le public ne peuvent plus contenir de balises.
--    < et > deviennent ‹ et › (même aspect à l'écran), sur toutes les colonnes texte de premier niveau.
create or replace function public.neutraliser_balises()
returns trigger language plpgsql set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if j::text !~ '[<>]' then return new; end if;
  select jsonb_object_agg(k, case when jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '[<>]'
                                  then to_jsonb(translate(v #>> '{}', '<>', '‹›')) else v end)
    into j from jsonb_each(j) e(k, v);
  return jsonb_populate_record(new, j);
end $$;

do $$
declare t text;
begin
  foreach t in array array['reservations','clients','commandes','commande_lignes','avis','leads_inscription','commercants','catalogue'] loop
    execute format('drop trigger if exists zz_neutraliser_balises on public.%I', t);
    execute format('create trigger zz_neutraliser_balises before insert or update on public.%I for each row execute function public.neutraliser_balises()', t);
  end loop;
end $$;

-- 4. Limite de fréquence partagée (compteur par clé et par fenêtre).
create table if not exists public.securite_limites (
  cle text not null,
  fenetre timestamptz not null,
  nb int not null default 0,
  primary key (cle, fenetre)
);
alter table public.securite_limites enable row level security;
revoke all on public.securite_limites from anon, authenticated;

create or replace function public.limite_frequence(p_cle text, p_max int, p_secondes int)
returns boolean language plpgsql security definer set search_path = public as $$
declare f timestamptz := to_timestamp(floor(extract(epoch from now()) / p_secondes) * p_secondes); n int;
begin
  insert into securite_limites (cle, fenetre, nb) values (p_cle, f, 1)
  on conflict (cle, fenetre) do update set nb = securite_limites.nb + 1 returning nb into n;
  if random() < 0.01 then delete from securite_limites where fenetre < now() - interval '2 days'; end if;
  return n <= p_max;
end $$;
revoke all on function public.limite_frequence(text, int, int) from public, anon, authenticated;
grant execute on function public.limite_frequence(text, int, int) to service_role;

-- Réservations faites par le public (sans compte) : 10 par heure et par téléphone ou e-mail.
create or replace function public.reservations_limite_public()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'anon' then
    if not limite_frequence('resa:' || lower(coalesce(nullif(new.telephone, ''), new.email, 'x')), 10, 3600) then
      raise exception 'Trop de réservations en peu de temps. Réessayez dans une heure.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reservations_limite_public on public.reservations;
create trigger reservations_limite_public before insert on public.reservations
  for each row execute function public.reservations_limite_public();

-- 8. Compteur des codes promo : seulement juste après une vraie inscription avec ce code,
--    et au plus une fois toutes les 30 secondes par code.
alter table public.codes_promo add column if not exists dernier_increment_at timestamptz;
create or replace function public.incrementer_utilisation_code(p_code_id uuid)
returns void language sql security definer set search_path = public as $$
  update codes_promo cp
     set utilisations = utilisations + 1, dernier_increment_at = now()
   where cp.id = p_code_id
     and exists (select 1 from commercants c
                  where (c.code_promo_id = cp.id or upper(c.code_promo_utilise) = upper(cp.code))
                    and c.created_at > now() - interval '30 minutes')
     and (cp.dernier_increment_at is null or cp.dernier_increment_at < now() - interval '30 seconds');
$$;

-- 10. Envois de fichiers : images seulement, 20 Mo au plus, sur les 4 dossiers sans limite.
update storage.buckets
   set file_size_limit = 20971520,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif']
 where id in ('canva-import','demos-media','galerie-boutique','photos-produits');

-- 2. Commande : le navigateur ne choisit plus librement le statut ni l'état de l'empreinte
--    (seulement les deux valeurs que le panier envoie), et 30 commandes par heure et par e-mail au plus.
do $$
declare d text := pg_get_functiondef('public.checkout_create_order(jsonb,jsonb,jsonb)'::regprocedure); n text;
begin
  n := replace(d, $a$coalesce(p_commande->>'statut', 'nouvelle')$a$,
                  $a$(case when p_commande->>'statut' = 'empreinte_pending' then 'empreinte_pending' else 'nouvelle' end)$a$);
  n := replace(n, $a$coalesce(p_commande->>'empreinte_status', 'none')$a$,
                  $a$(case when p_commande->>'empreinte_status' = 'pending' then 'pending' else 'none' end)$a$);
  n := replace(n, $a$    raise exception 'email requis';
  end if;$a$,
                  $a$    raise exception 'email requis';
  end if;
  if not public.limite_frequence('cmd:' || lower(v_email), 30, 3600) then
    raise exception 'Trop de commandes en peu de temps. Réessayez plus tard.';
  end if;$a$);
  if n = d or position('limite_frequence' in n) = 0 or position('empreinte_pending'' then ''empreinte_pending''' in n) = 0
     or position('''pending'' then ''pending''' in n) = 0 then
    raise exception 'checkout_create_order : remplacement incomplet, rien n''est changé';
  end if;
  execute n;
end $$;
