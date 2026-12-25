-- Réservations de table → fichier clients (demande de Paul, 25/12/2026)
-- Avant : seules les commandes et les comptes créaient une fiche client, et
-- reservations.client_id restait toujours vide.
-- Désormais une réservation validée (carte enregistrée, ou présence validée par le
-- restaurateur) est reliée à la fiche du client, créée si elle n'existe pas.
-- Une réservation abandonnée à l'étape de la carte (statut 'nouvelle') n'ajoute rien.
-- Aucun accord marketing n'est donné : les consentements restent à false.

-- L'e-mail est facultatif dans le formulaire de réservation.
alter table public.clients alter column email drop not null;

-- Clé de comparaison : 06 12 34 56 78, +33 6 12 34 56 78 et 0033612345678 → 612345678
create or replace function public.cle_telephone(p_tel text)
returns text
language sql immutable set search_path to 'public'
as $$
  select nullif(regexp_replace(
           case when btrim(coalesce(p_tel, '')) ~ '^(\+|00)'
                then regexp_replace(regexp_replace(p_tel, '\D', '', 'g'), '^(00)?(33|32)?', '')
                else regexp_replace(coalesce(p_tel, ''), '\D', '', 'g') end,
           '^0', ''), '');
$$;

create or replace function public.reservations_relier_client()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_email text := nullif(btrim(new.email), '');
  v_tel   text := public.cle_telephone(new.telephone);
  v_id    uuid;
begin
  if new.client_id is not null or new.statut not in ('confirmee', 'arrivee', 'no_show') then
    return new;
  end if;

  -- 1. Même e-mail dans cette boutique
  if v_email is not null then
    select id into v_id from clients
     where commercant_id = new.commercant_id and lower(email) = lower(v_email)
     order by created_at limit 1;
  end if;

  -- 2. Sinon même téléphone
  if v_id is null and length(v_tel) >= 8 then
    select id into v_id from clients
     where commercant_id = new.commercant_id and public.cle_telephone(telephone) = v_tel
     order by created_at limit 1;
  end if;

  if v_id is null then
    insert into clients (commercant_id, email, nom, prenom, telephone)
    values (new.commercant_id, v_email, new.nom_client,
            nullif(btrim(new.prenom_client), ''), new.telephone)
    on conflict (commercant_id, email) do update set email = clients.email
    returning id into v_id;
    perform recalculer_segments_client(v_id);
  else
    -- Complète seulement un e-mail manquant, et seulement si le nom correspond :
    -- l'e-mail ouvre l'accès à la fiche dans l'espace client.
    update clients set email = v_email
     where id = v_id and email is null and v_email is not null
       and lower(btrim(nom)) = lower(btrim(new.nom_client));
  end if;

  new.client_id := v_id;
  return new;
exception when others then
  -- Le fichier clients ne doit jamais empêcher une réservation.
  raise warning 'reservations_relier_client: %', sqlerrm;
  new.client_id := null;
  return new;
end;
$$;
revoke all on function public.reservations_relier_client() from public, anon, authenticated;

drop trigger if exists reservations_relier_client on public.reservations;
create trigger reservations_relier_client
  before insert or update of statut on public.reservations
  for each row execute function public.reservations_relier_client();

-- Vue lue par l'onglet clients : mêmes colonnes, dans le même ordre, plus trois à la fin.
create or replace view public.clients_crm with (security_invoker = true) as
select c.id, c.commercant_id, c.email, c.prenom, c.nom, c.telephone, c.created_at,
       c.nb_commandes, c.nb_noshow, c.total_depense_cents, c.panier_moyen_cents,
       c.premiere_commande_at, c.derniere_commande_at, c.produits_preferes,
       c.categories_preferees, c.segments, c.opt_out_sms, c.opt_out_push, c.opt_out_email,
       case when c.derniere_commande_at is null then null::integer
            else extract(day from now() - c.derniere_commande_at)::integer
       end as jours_depuis_derniere_cmd,
       case when c.nb_commandes >= 10 then 'vip'::text
            when c.nb_commandes >= 3 then 'fidele'::text
            when c.nb_commandes >= 1 then 'actif'::text
            else 'prospect'::text
       end as niveau_fidelite,
       r.nb_reservations,
       r.derniere_reservation_at,
       greatest(c.derniere_commande_at, r.derniere_creation_at) as derniere_activite_at
  from public.clients c
  left join lateral (
    select count(*)::integer as nb_reservations,
           max((x.date_reservation + x.heure_reservation) at time zone 'Europe/Paris') as derniere_reservation_at,
           max(x.created_at) as derniere_creation_at
      from public.reservations x
     where x.client_id = c.id and x.statut in ('confirmee', 'arrivee', 'no_show')
  ) r on true;
