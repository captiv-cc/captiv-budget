-- ============================================================================
-- Sécurité : fermer par défaut l'exécution des fonctions aux anonymes.
--
-- Constat du 10/12/2026, mesuré sur la base, pas déduit des fichiers : les 145
-- fonctions du schéma public sont exécutables par `anon`, donc par n'importe
-- qui sur Internet, la clé anon étant publique dans le bundle. Or 40 seulement
-- ont été ouvertes volontairement (partages par jeton, check matériel, fiche
-- intermittent), ce qui fait 43 signatures avec les surcharges.
--
-- Deux mécanismes expliquent les autres :
--   1. le privilège par défaut que Supabase pose sur le schéma public, qui
--      ouvre automatiquement chaque nouvelle fonction à anon ;
--   2. un droit EXECUTE accordé à PUBLIC sur 57 fonctions, qui court-circuite
--      tout retrait visant anon nommément.
--
-- Ce n'était pas une faille en soi : chaque fonction vérifie son appelant, et
-- les sondages sur les plus sensibles (embauche_fiche_appliquer, qui écrit des
-- numéros de sécu) tiennent. Mais ce contrôle interne était l'unique barrière.
-- Une seule fonction distraite suffisait : seed_event_types_for_org ne vérifie
-- rien et accepte n'importe quel org_id.
--
-- Après cette migration, toute nouvelle fonction est fermée à anon, et son
-- ouverture devient un geste explicite.
--
-- Rejouée et vérifiée sur une base locale montée depuis schema_prod.sql.
-- ============================================================================

BEGIN;

-- ── 1. Couper la reconduction automatique ───────────────────────────────────
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon;

DO $$
BEGIN
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
             REVOKE EXECUTE ON FUNCTIONS FROM anon';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'privilege par defaut de supabase_admin non modifie : sans effet sur nos fonctions, toutes detenues par postgres';
END $$;

-- ── 2. Retirer le droit accordé à PUBLIC ────────────────────────────────────
-- Vérifié avant : chaque fonction porte déjà un droit explicite pour
-- authenticated et service_role. Le Desk n'est donc pas touché.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- ── 3. Retirer le droit d'anon ──────────────────────────────────────────────
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- ── 4. Redonner, une par une, aux 43 signatures publiques voulues ──────────
GRANT EXECUTE ON FUNCTION public._embauche_piece_depot_ok(p_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_add_comment(p_token text, p_item_id uuid, p_block_id uuid, p_kind text, p_body text, p_user_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_add_item(p_token text, p_block_id uuid, p_designation text, p_quantite integer, p_user_name text, p_loueur_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_close_essais(p_token text, p_user_name text, p_archive_path text, p_archive_filename text, p_archive_size_bytes bigint, p_archive_mime text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_close_rendu(p_token text, p_user_name text, p_archive_path text, p_archive_filename text, p_archive_size_bytes bigint, p_archive_mime text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_delete_additif(p_token text, p_item_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_set_flag(p_token text, p_item_id uuid, p_flag text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_set_removed(p_token text, p_item_id uuid, p_removed boolean, p_reason text, p_user_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_set_rendu_feedback(p_token text, p_user_name text, p_body text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_set_rendu_feedback_loueur(p_token text, p_user_name text, p_loueur_id uuid, p_body text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_action_toggle(p_token text, p_item_id uuid, p_user_name text, p_phase text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_delete_photo(p_token text, p_photo_id uuid, p_user_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_session_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_update_photo_caption(p_token text, p_photo_id uuid, p_caption text, p_user_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.check_upload_photo(p_token text, p_item_id uuid, p_block_id uuid, p_kind text, p_storage_path text, p_mime_type text, p_size_bytes bigint, p_width integer, p_height integer, p_caption text, p_user_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.embauche_fiche_contexte(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.embauche_fiche_soumettre(p_token text, p_fiche jsonb) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_add_ref(p_token text, p_password text, p_kind text, p_valeur text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_comment(p_token text, p_password text, p_contenu_id uuid, p_body text, p_author_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_create(p_token text, p_password text, p_payload jsonb, p_author_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_delete(p_token text, p_password text, p_contenu_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_contenus_update(p_token text, p_password text, p_contenu_id uuid, p_patch jsonb, p_author_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_deroule_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_deroule_set_creneau_statut(p_token text, p_creneau_id uuid, p_statut text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_equipe_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_livrables_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_logistique_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_matos_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_musique_autor_comment(p_token text, p_link_id uuid, p_body text, p_author_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_musique_autor_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_musique_autor_update(p_token text, p_link_id uuid, p_patch jsonb, p_author_name text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_plans_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_deroule_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_equipe_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_equipe_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_livrables_fetch(p_token text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_livrables_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_logistique_v0_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_materiel_fetch(p_token text, p_password text) TO anon;
GRANT EXECUTE ON FUNCTION public.share_projet_plans_fetch(p_token text, p_password text) TO anon;

-- ── 4 bis. Les fonctions d'aide appelées DANS les policies ──────────────────
-- Sans elles, une RLS qui appelle get_user_org_id() lève « permission denied »
-- au lieu de renvoyer zéro ligne : la requête échoue au lieu d'être vide.
-- Toutes renvoient un booléen ou l'organisation de l'appelant, donc faux ou
-- NULL pour un anonyme. Les exposer n'ouvre aucune donnée.
GRANT EXECUTE ON FUNCTION public.can_edit_outil(pid uuid, outil text) TO anon;
GRANT EXECUTE ON FUNCTION public.can_read_outil(pid uuid, outil text) TO anon;
GRANT EXECUTE ON FUNCTION public.can_see_project(pid uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO anon;
GRANT EXECUTE ON FUNCTION public.embauche_cout_readable(e_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.embauche_dossier_editable(d_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.embauche_dossier_readable(d_id uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.get_user_org_id() TO anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
GRANT EXECUTE ON FUNCTION public.is_project_member(pid uuid) TO anon;

-- ── 5. Figer le search_path de la seule SECURITY DEFINER qui ne l'avait pas ─
-- seed_event_types_for_org s'exécute avec les droits de son propriétaire et
-- résolvait ses tables via le chemin de recherche de la session. Un ALTER
-- suffit, pas besoin de réécrire le corps.
ALTER FUNCTION public.seed_event_types_for_org(uuid)
  SET search_path = public, extensions;

-- ── 5. Garde-fou ────────────────────────────────────────────────────────────
-- Les fonctions d'extension (unaccent) appartiennent à supabase_admin et ne
-- touchent aucune donnée : on les sort du compte.
DO $$
DECLARE n integer; liste text;
BEGIN
  SELECT count(*), string_agg(p.proname, ', ' ORDER BY p.proname)
    INTO n, liste
    FROM pg_proc p
    JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'public'
     AND p.proowner::regrole::text <> 'supabase_admin'
     AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF n <> 53 THEN
    RAISE EXCEPTION 'anon execute % fonctions, 53 attendues. En trop ou en moins : %', n, liste;
  END IF;
END $$;

COMMIT;
