-- Le bon de commande d'un projet suit l'ecriture sur les infos du projet.
-- Decision de Hugo du 11/12/2026.
--
-- Avant, la base disait autre chose que la policy. `projects_scoped_update`
-- autorise deja `can_edit_outil(id,'projet_info')`, mais le trigger remettait
-- l'ancienne valeur de bon_commande pour qui n'etait ni administrateur ni
-- charge de production. Les deux ne disaient pas la meme chose, et c'est le
-- trigger qui gagnait, en silence.
--
-- Ce qui change, et seulement ca : bon_commande sort de la liste. Les SEPT
-- autres colonnes y restent, org_id et client_id en tete, parce que ce sont
-- des frontieres entre organisations et non des references de dossier. Un
-- numero de bon de commande n'est pas de la meme nature, et c'est ce qui rend
-- l'ouverture etroite acceptable.
--
-- Le RAISE est une ceinture : un compte sans droit sur les infos du projet ne
-- passe meme pas la policy d'update, donc PostgREST lui rend zero ligne sans
-- erreur et ce trigger n'est jamais atteint. Il sert si la policy s'elargit
-- un jour, et il ne se declenche que si la valeur CHANGE vraiment : sinon un
-- enregistrement de formulaire qui renvoie la ligne entiere echouerait sans
-- que personne ait touche au bon de commande.
--
-- CREATE OR REPLACE ne change pas les droits de la fonction : son proacl est
-- conserve, donc pas de GRANT ni de REVOKE a reposer ici.

CREATE OR REPLACE FUNCTION public.projects_guard_admin_cols()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Contexte service_role / migration / job SQL : auth.uid() est NULL, on
  -- ne bride rien (aucune edge function n'écrit sur projects aujourd'hui,
  -- mais on ne veut pas piéger un futur back-office).
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF is_admin() OR current_user_role() = 'charge_prod' THEN
    RETURN NEW;
  END IF;

  -- bon_commande suit le droit d'écriture sur les infos du projet, et non
  -- plus le rôle. C'est une référence de dossier, pas une frontière entre
  -- organisations.
  IF NEW.bon_commande IS DISTINCT FROM OLD.bon_commande
     AND NOT can_edit_outil(NEW.id, 'projet_info') THEN
    RAISE EXCEPTION
      'Le bon de commande demande le droit d''écriture sur les infos du projet.'
      USING ERRCODE = '42501';
  END IF;

  -- Le reste de l'administratif ne s'édite pas hors administrateur et chargé
  -- de production : l'organisation et le client sont des frontières entre
  -- organisations, le statut et l'archivage engagent tout le monde.
  NEW.org_id       := OLD.org_id;
  NEW.client_id    := OLD.client_id;
  NEW.status       := OLD.status;
  NEW.archived_at  := OLD.archived_at;
  NEW.ref_projet   := OLD.ref_projet;
  NEW.date_devis   := OLD.date_devis;
  NEW.note_prod    := OLD.note_prod;
  RETURN NEW;
END;
$function$;

-- Le commentaire CATALOGUE, que CREATE OR REPLACE conserve tel quel : sans
-- cette ligne, la base continue d'annoncer l'ancienne regle a qui l'interroge,
-- alors meme que le corps de la fonction porte la nouvelle.
COMMENT ON FUNCTION public.projects_guard_admin_cols() IS
  'PROJ-INFO-EDIT : fige les colonnes administratives de projects (org_id, client_id, status, archived_at, ref_projet, date_devis, note_prod) pour les profils qui editent la fiche via le droit outil projet_info. bon_commande fait exception depuis le 12/12/2026 : il suit ce droit, et un compte qui ne l''a pas se voit refuser le changement par une erreur 42501. Admin et charge_prod passent au travers.';
