


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "unaccent" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT project_id INTO v_project_id
    FROM matos_versions WHERE id = p_version_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'version introuvable' USING ERRCODE = '22023';
  END IF;

  IF NOT can_edit_outil(v_project_id, 'materiel') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN v_project_id;
END;
$$;


ALTER FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_check_authed_user_name"() RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT NULLIF(trim(full_name), '')
    INTO v_name
    FROM profiles
   WHERE id = auth.uid();

  RETURN COALESCE(v_name, 'Utilisateur');
END;
$$;


ALTER FUNCTION "public"."_check_authed_user_name"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_result     jsonb;
BEGIN
  SELECT project_id INTO v_project_id
    FROM matos_versions WHERE id = p_version_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'version introuvable' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'version', (
      SELECT jsonb_build_object(
        'id', mv.id,
        'project_id', mv.project_id,
        'numero', mv.numero,
        'label', mv.label,
        'notes', mv.notes,
        'is_active', mv.is_active,
        'closed_at', mv.closed_at,
        'closed_by_name', mv.closed_by_name,
        'bilan_archive_path', mv.bilan_archive_path,
        -- MAT-13A : champs de clôture rendu
        'rendu_closed_at', mv.rendu_closed_at,
        'rendu_closed_by_name', mv.rendu_closed_by_name,
        'bon_retour_archive_path', mv.bon_retour_archive_path,
        -- MAT-13G : feedback global (texte libre en tête de checklist retour)
        'rendu_feedback', mv.rendu_feedback
      )
      FROM matos_versions mv WHERE mv.id = p_version_id
    ),
    'project', (
      SELECT jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'ref_projet', p.ref_projet
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mb.id,
          'titre', mb.titre,
          'couleur', mb.couleur,
          'affichage', mb.affichage,
          'sort_order', mb.sort_order
        ) ORDER BY mb.sort_order, mb.created_at
      )
      FROM matos_blocks mb WHERE mb.version_id = p_version_id
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mi.id,
          'block_id', mi.block_id,
          'materiel_bdd_id', mi.materiel_bdd_id,
          'label', mi.label,
          'designation', mi.designation,
          'quantite', mi.quantite,
          'remarques', mi.remarques,
          'flag', mi.flag,
          'pre_check_at', mi.pre_check_at,
          'pre_check_by', mi.pre_check_by,
          'pre_check_by_name', mi.pre_check_by_name,
          -- MAT-13A : post_check pour la phase rendu
          'post_check_at', mi.post_check_at,
          'post_check_by', mi.post_check_by,
          'post_check_by_name', mi.post_check_by_name,
          'added_during_check', mi.added_during_check,
          'added_by', mi.added_by,
          'added_by_name', mi.added_by_name,
          'added_at', mi.added_at,
          'removed_at', mi.removed_at,
          'removed_by_name', mi.removed_by_name,
          'removed_reason', mi.removed_reason,
          'sort_order', mi.sort_order
        ) ORDER BY mi.sort_order, mi.created_at
      )
      FROM matos_items mi
      JOIN matos_blocks mb ON mb.id = mi.block_id
      WHERE mb.version_id = p_version_id
    ), '[]'::jsonb),
    'loueurs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'nom', f.nom,
          'couleur', f.couleur
        )
      )
      FROM fournisseurs f
      WHERE f.id IN (
        SELECT DISTINCT mil.loueur_id
          FROM matos_item_loueurs mil
          JOIN matos_items mi  ON mi.id = mil.item_id
          JOIN matos_blocks mb ON mb.id = mi.block_id
         WHERE mb.version_id = p_version_id
      )
    ), '[]'::jsonb),
    'item_loueurs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mil.id,
          'item_id', mil.item_id,
          'loueur_id', mil.loueur_id,
          'numero_reference', mil.numero_reference,
          'sort_order', mil.sort_order
        )
      )
      FROM matos_item_loueurs mil
      JOIN matos_items  mi ON mi.id = mil.item_id
      JOIN matos_blocks mb ON mb.id = mi.block_id
      WHERE mb.version_id = p_version_id
    ), '[]'::jsonb),
    'version_loueur_infos', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', vli.id,
          'version_id', vli.version_id,
          'loueur_id', vli.loueur_id,
          'infos_logistique', vli.infos_logistique,
          -- MAT-13G : feedback par loueur (texte libre affiché sur bon retour)
          'rendu_feedback', vli.rendu_feedback,
          'updated_at', vli.updated_at
        )
      )
      FROM matos_version_loueur_infos vli
      WHERE vli.version_id = p_version_id
    ), '[]'::jsonb),
    'comments', COALESCE((
      SELECT jsonb_agg(c ORDER BY (c->>'created_at')::timestamptz)
      FROM (
        SELECT jsonb_build_object(
          'id', mc.id,
          'item_id', mc.item_id,
          'block_id', mc.block_id,
          'kind', mc.kind,
          'body', mc.body,
          'author_id', mc.author_id,
          'author_name', mc.author_name,
          'created_at', mc.created_at
        ) AS c
        FROM matos_item_comments mc
        JOIN matos_items  mi ON mc.item_id = mi.id
        JOIN matos_blocks mb ON mb.id = mi.block_id
        WHERE mb.version_id = p_version_id

        UNION ALL

        SELECT jsonb_build_object(
          'id', mc.id,
          'item_id', mc.item_id,
          'block_id', mc.block_id,
          'kind', mc.kind,
          'body', mc.body,
          'author_id', mc.author_id,
          'author_name', mc.author_name,
          'created_at', mc.created_at
        ) AS c
        FROM matos_item_comments mc
        JOIN matos_blocks mb ON mb.id = mc.block_id
        WHERE mb.version_id = p_version_id
      ) sub
    ), '[]'::jsonb),
    'attachments', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ma.id,
          'version_id', ma.version_id,
          'title', ma.title,
          'filename', ma.filename,
          'storage_path', ma.storage_path,
          'size_bytes', ma.size_bytes,
          'mime_type', ma.mime_type,
          'uploaded_by_name', ma.uploaded_by_name,
          'created_at', ma.created_at
        ) ORDER BY ma.created_at
      )
      FROM matos_version_attachments ma
      WHERE ma.version_id = p_version_id
    ), '[]'::jsonb),
    'photos', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mp.id,
          'version_id', mp.version_id,
          'item_id', mp.item_id,
          'block_id', mp.block_id,
          'kind', mp.kind,
          'storage_path', mp.storage_path,
          'mime_type', mp.mime_type,
          'size_bytes', mp.size_bytes,
          'width', mp.width,
          'height', mp.height,
          'caption', mp.caption,
          'uploaded_by', mp.uploaded_by,
          'uploaded_by_name', mp.uploaded_by_name,
          'created_at', mp.created_at
        ) ORDER BY mp.created_at
      )
      FROM matos_item_photos mp
      WHERE mp.version_id = p_version_id
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_check_token_get_phase"("p_token" "text") RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_phase text;
BEGIN
  SELECT phase INTO v_phase
    FROM matos_check_tokens
   WHERE token = p_token
     AND revoked_at IS NULL
     AND (expires_at IS NULL OR expires_at > now());
  IF v_phase IS NULL THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
  RETURN v_phase;
END;
$$;


ALTER FUNCTION "public"."_check_token_get_phase"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_check_token_get_version_id"("p_token" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id uuid;
BEGIN
  SELECT version_id INTO v_version_id
    FROM matos_check_tokens
   WHERE token = p_token
     AND revoked_at IS NULL
     AND (expires_at IS NULL OR expires_at > now());
  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
  -- Touch last_accessed_at (best effort, on échoue pas l'appel si busy)
  UPDATE matos_check_tokens
     SET last_accessed_at = now()
   WHERE token = p_token;
  RETURN v_version_id;
END;
$$;


ALTER FUNCTION "public"."_check_token_get_version_id"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text" DEFAULT NULL::"text", "p_need_edit" boolean DEFAULT false) RETURNS TABLE("project_id" "uuid", "can_edit" boolean, "label" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id    uuid;
  v_can_edit      boolean;
  v_label         text;
  v_password_hash text;
  v_password_hint text;
BEGIN
  SELECT t.project_id, t.can_edit, t.label, t.password_hash, t.password_hint
    INTO v_project_id, v_can_edit, v_label, v_password_hash, v_password_hint
    FROM contenus_share_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;

  IF v_password_hash IS NOT NULL THEN
    IF p_password IS NULL OR length(p_password) = 0 THEN
      RAISE EXCEPTION 'password required'
        USING ERRCODE = '28P01', HINT = COALESCE(v_password_hint, '');
    END IF;
    IF crypt(p_password, v_password_hash) <> v_password_hash THEN
      RAISE EXCEPTION 'invalid password'
        USING ERRCODE = '28P01', HINT = COALESCE(v_password_hint, '');
    END IF;
  END IF;

  -- Un lien de suivi ne devient jamais un lien d'édition, mot de passe ou pas.
  IF p_need_edit AND NOT v_can_edit THEN
    RAISE EXCEPTION 'lien en lecture seule' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY SELECT v_project_id, v_can_edit, v_label;
END;
$$;


ALTER FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text", "p_need_edit" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") RETURNS SETOF "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  -- membres assignés directement
  select distinct c.user_id
  from projet_deroule_creneau_membres m
  join projet_membres pm on pm.id = m.membre_id
  join contacts c on c.id = pm.contact_id
  where m.creneau_id = p_creneau_id and c.user_id is not null
  union
  -- cadreur propriétaire de la lane (type personne)
  select distinct c.user_id
  from projet_deroule_creneaux cr
  join projet_deroule_lanes l on l.id = cr.lane_id and l.type = 'personne'
  join projet_membres pm on pm.id = l.membre_id
  join contacts c on c.id = pm.contact_id
  where cr.id = p_creneau_id and c.user_id is not null
$$;


ALTER FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") IS 'user_ids des cadreurs d''un créneau (lane personne ∪ creneau_membres → contacts.user_id).';



CREATE OR REPLACE FUNCTION "public"."_deroule_share_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "show_sensitive" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
    SELECT t.project_id, t.show_sensitive
      FROM deroule_share_tokens t
     WHERE t.token = p_token
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_deroule_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_embauche_fiche_notifier"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_dossier   text;
  v_projet    uuid;
  v_lien      text;
  v_qui       text;
  v_dest      uuid;
  v_prefs     jsonb;
  v_existante RECORD;
  v_n         integer;
BEGIN
  SELECT d.nom, d.project_id INTO v_dossier, v_projet
    FROM embauche_dossiers d WHERE d.id = NEW.dossier_id;
  v_qui := NULLIF(btrim(COALESCE(NEW.prenom, '') || ' ' || NEW.nom), '');

  -- La vue d'ensemble /embauches est réservée aux admin : un chargé de prod
  -- cliquerait sur un refus. L'onglet du projet, lui, s'ouvre pour les deux.
  v_lien := CASE WHEN v_projet IS NULL
                 THEN '/embauches'
                 ELSE '/projets/' || v_projet || '/embauches' END;

  -- Seuls ceux qui peuvent lire une fiche sont prévenus qu'il y en a une.
  FOR v_dest IN
    SELECT p.id FROM profiles p
     WHERE p.org_id = NEW.org_id
       AND p.role IN ('admin', 'charge_prod')
  LOOP
    SELECT notif_prefs INTO v_prefs FROM user_settings WHERE user_id = v_dest;
    IF v_prefs IS NOT NULL
       AND COALESCE((v_prefs->>'embauches_fiches')::boolean, true) = false THEN
      CONTINUE;
    END IF;

    SELECT id, COALESCE((data->>'count')::int, 1) AS cnt INTO v_existante
      FROM notifications
     WHERE user_id = v_dest
       AND type = 'embauche_fiche'
       AND lu = false
       AND data->>'dossier_id' = NEW.dossier_id::text
       AND created_at > now() - interval '6 hours'
     ORDER BY created_at DESC
     LIMIT 1;

    IF v_existante.id IS NOT NULL THEN
      v_n := v_existante.cnt + 1;
      UPDATE notifications
         SET corps = v_n || ' fiches reçues, dernière : ' || COALESCE(v_qui, 'sans nom'),
             data = jsonb_set(COALESCE(data, '{}'::jsonb), '{count}', to_jsonb(v_n)),
             created_at = now()
       WHERE id = v_existante.id;
    ELSE
      INSERT INTO notifications (user_id, type, titre, corps, link_web, project_id, data)
      VALUES (
        v_dest,
        'embauche_fiche',
        'Fiche intermittent reçue',
        COALESCE(v_qui, 'Quelqu''un') || ' a rempli sa fiche'
          || COALESCE(' pour ' || v_dossier, ''),
        v_lien,
        v_projet,
        jsonb_build_object(
          'dossier_id', NEW.dossier_id,
          'dossier_nom', v_dossier,
          'count', 1
        )
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."_embauche_fiche_notifier"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") RETURNS TABLE("token_id" "uuid", "org_id" "uuid", "dossier_id" "uuid", "embauche_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT t.id, t.org_id, t.dossier_id, t.embauche_id, t.usage_count, t.usage_max
    INTO v
    FROM embauche_fiche_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF v.id IS NULL THEN
    RAISE EXCEPTION 'lien invalide ou expiré' USING ERRCODE = '28000';
  END IF;

  IF v.usage_count >= v.usage_max THEN
    RAISE EXCEPTION 'lien épuisé' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY SELECT v.id, v.org_id, v.dossier_id, v.embauche_id;
END;
$$;


ALTER FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM embauche_fiche_tokens t
     WHERE t.id = _embauche_piece_token_id(p_name)
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
  );
$$;


ALTER FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_embauche_piece_org"("p_name" "text") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
  SELECT t.org_id FROM embauche_fiche_tokens t
   WHERE t.id = _embauche_piece_token_id(p_name);
$$;


ALTER FUNCTION "public"."_embauche_piece_org"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_embauche_piece_token_id"("p_name" "text") RETURNS "uuid"
    LANGUAGE "sql" IMMUTABLE
    AS $_$
  SELECT CASE
    WHEN split_part(COALESCE(p_name, ''), '/', 1)
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(p_name, '/', 1)::uuid
  END;
$_$;


ALTER FUNCTION "public"."_embauche_piece_token_id"("p_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_equipe_share_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "scope" "text", "lot_id" "uuid", "show_sensitive" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
    SELECT t.project_id, t.scope, t.lot_id, t.show_sensitive
      FROM equipe_share_tokens t
     WHERE t.token = p_token
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_equipe_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_logistique_share_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "label" "text", "show_overview" boolean, "show_synthese" boolean, "show_personnes" boolean)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
    SELECT t.project_id, t.label, t.show_overview, t.show_synthese, t.show_personnes
      FROM logistique_share_tokens t
     WHERE t.token = p_token
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_logistique_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_liste uuid;
  v_id    uuid;
BEGIN
  v_liste := COALESCE(p_liste, _matos_liste_principale(p_project));
  IF v_liste IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT id INTO v_id
    FROM matos_versions
   WHERE matos_liste_id = v_liste AND is_active = true
   LIMIT 1;
  IF v_id IS NULL THEN
    SELECT id INTO v_id
      FROM matos_versions
     WHERE matos_liste_id = v_liste
     ORDER BY created_at DESC
     LIMIT 1;
  END IF;
  RETURN v_id;
END;
$$;


ALTER FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT id FROM matos_listes
   WHERE project_id = p_project
   ORDER BY archived ASC, sort_order ASC, created_at ASC
   LIMIT 1
$$;


ALTER FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_count integer;
BEGIN
  IF p_item_id IS NOT NULL THEN
    SELECT count(*) INTO v_count
      FROM matos_item_photos
     WHERE item_id = p_item_id;
  ELSE
    SELECT count(*) INTO v_count
      FROM matos_item_photos
     WHERE block_id = p_block_id;
  END IF;

  IF v_count >= 10 THEN
    RAISE EXCEPTION 'limite de 10 photos atteinte pour cet ancrage'
      USING ERRCODE = '23514';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") RETURNS TABLE("version_id" "uuid", "block_id" "uuid")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  -- XOR check côté input (redondant avec le CHECK DB, mais permet un
  -- message d'erreur plus clair avant insert).
  IF (p_item_id IS NULL AND p_block_id IS NULL)
     OR (p_item_id IS NOT NULL AND p_block_id IS NOT NULL) THEN
    RAISE EXCEPTION 'anchor invalide : fournir item_id OU block_id (exactement un)'
      USING ERRCODE = '22023';
  END IF;

  IF p_item_id IS NOT NULL THEN
    -- Photo problème : ancrage item → on remonte au bloc parent.
    RETURN QUERY
      SELECT mb.version_id, mi.block_id
        FROM matos_items mi
        JOIN matos_blocks mb ON mb.id = mi.block_id
       WHERE mi.id = p_item_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
    END IF;
  ELSE
    -- Photo pack : ancrage bloc direct.
    RETURN QUERY
      SELECT mb.version_id, mb.id
        FROM matos_blocks mb
       WHERE mb.id = p_block_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'bloc introuvable' USING ERRCODE = '22023';
    END IF;
  END IF;
END;
$$;


ALTER FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_matos_share_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "version_id_resolved" "uuid", "config" "jsonb", "label" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_token_row record;
  v_resolved  uuid;
BEGIN
  SELECT t.project_id, t.version_id, t.matos_liste_id, t.config, t.label
    INTO v_token_row
    FROM matos_share_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token'
      USING ERRCODE = '28000';
  END IF;

  -- Mode snapshot : version figée. Mode active : suit la liste du token
  -- (fallback liste principale du projet).
  IF v_token_row.version_id IS NOT NULL THEN
    v_resolved := v_token_row.version_id;
  ELSE
    v_resolved := _matos_active_version(v_token_row.project_id, v_token_row.matos_liste_id);
  END IF;

  RETURN QUERY SELECT
    v_token_row.project_id,
    v_resolved,
    v_token_row.config,
    v_token_row.label;
END;
$$;


ALTER FUNCTION "public"."_matos_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  SELECT t.project_id INTO v_project_id
    FROM musique_autor_share_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
  RETURN v_project_id;
END;
$$;


ALTER FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_plans_on_organisation_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  PERFORM _plans_seed_default_categories(NEW.id);
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."_plans_on_organisation_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  INSERT INTO plan_categories (org_id, key, label, color, sort_order, is_default)
  VALUES
    (p_org_id, 'camera',     'Caméra',                '#4d9fff', 10, true),
    (p_org_id, 'lumiere',    'Lumière',               '#ffce00', 20, true),
    (p_org_id, 'son',         'Son',                  '#9c5ffd', 30, true),
    (p_org_id, 'video',      'Vidéo / Régie',         '#ff5ac4', 40, true),
    (p_org_id, 'reseau',     'Réseau / Comms',        '#00c875', 50, true),
    (p_org_id, 'plateau',    'Plateau / Scène',       '#ff9f0a', 60, true),
    (p_org_id, 'logistique', 'Logistique',            '#ffa657', 70, true),
    (p_org_id, 'securite',   'Sécurité',              '#ff4757', 80, true),
    (p_org_id, 'storyboard', 'Storyboard / Découpage','#a8a8a8', 90, true),
    (p_org_id, 'autre',      'Autre',                 '#5c5c5c',100, true)
  ON CONFLICT (org_id, key) DO NOTHING;
END;
$$;


ALTER FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") IS 'Insère les 10 catégories par défaut pour une org donnée. Idempotent (ON CONFLICT DO NOTHING). Appelé par trigger au create d''une org + backfill des orgs existantes.';



CREATE OR REPLACE FUNCTION "public"."_plans_share_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "scope" "text", "selected_plan_ids" "uuid"[], "show_versions" boolean, "label" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_token_row record;
BEGIN
  SELECT t.project_id, t.scope, t.selected_plan_ids, t.show_versions, t.label
    INTO v_token_row
    FROM plans_share_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token'
      USING ERRCODE = '28000';
  END IF;

  RETURN QUERY SELECT
    v_token_row.project_id,
    v_token_row.scope,
    v_token_row.selected_plan_ids,
    v_token_row.show_versions,
    v_token_row.label;
END;
$$;


ALTER FUNCTION "public"."_plans_share_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'storage'
    AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM plans_share_tokens t
      WHERE t.revoked_at IS NULL
        AND (t.expires_at IS NULL OR t.expires_at > now())
        AND t.project_id = ((storage.foldername(p_path))[1])::uuid
    )
    OR EXISTS (
      SELECT 1
      FROM project_share_tokens t
      WHERE t.revoked_at IS NULL
        AND (t.expires_at IS NULL OR t.expires_at > now())
        AND t.enabled_pages ? 'plans'
        AND t.project_id = ((storage.foldername(p_path))[1])::uuid
    );
$$;


ALTER FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE project_share_tokens
     SET view_counts = view_counts || jsonb_build_object(
           p_page,
           COALESCE((view_counts->>p_page)::int, 0) + 1
         ),
         last_accessed_at = last_accessed_at || jsonb_build_object(
           p_page, to_jsonb(now())
         )
   WHERE token = p_token;
EXCEPTION WHEN OTHERS THEN
  -- best effort, on n'échoue jamais sur le bump
  NULL;
END;
$$;


ALTER FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text" DEFAULT NULL::"text") RETURNS TABLE("project_id" "uuid", "page_config" "jsonb", "enabled_pages" "jsonb", "label" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
    SELECT t.project_id,
           CASE
             WHEN p_page IS NULL THEN '{}'::jsonb
             ELSE COALESCE(t.page_configs->p_page, '{}'::jsonb)
           END,
           t.enabled_pages,
           t.label
      FROM project_share_tokens t
     WHERE t.token = p_token
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
       AND (p_page IS NULL OR t.enabled_pages ? p_page);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token (or page not enabled)' USING ERRCODE = '28000';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text" DEFAULT NULL::"text", "p_password" "text" DEFAULT NULL::"text") RETURNS TABLE("project_id" "uuid", "page_config" "jsonb", "enabled_pages" "jsonb", "label" "text")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_password_hash text;
  v_password_hint text;
  v_found         boolean := false;
BEGIN
  SELECT t.password_hash, t.password_hint, true
    INTO v_password_hash, v_password_hint, v_found
    FROM project_share_tokens t
   WHERE t.token = p_token
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now())
     AND (p_page IS NULL OR t.enabled_pages ? p_page);

  IF NOT v_found THEN
    RAISE EXCEPTION 'invalid or expired token (or page not enabled)'
      USING ERRCODE = '28000';
  END IF;

  IF v_password_hash IS NOT NULL THEN
    IF p_password IS NULL OR length(p_password) = 0 THEN
      RAISE EXCEPTION 'password required'
        USING ERRCODE = '28P01',
              HINT    = COALESCE(v_password_hint, '');
    END IF;
    IF crypt(p_password, v_password_hash) <> v_password_hash THEN
      RAISE EXCEPTION 'invalid password'
        USING ERRCODE = '28P01',
              HINT    = COALESCE(v_password_hint, '');
    END IF;
  END IF;

  RETURN QUERY
    SELECT t.project_id,
           CASE
             WHEN p_page IS NULL THEN '{}'::jsonb
             ELSE COALESCE(t.page_configs->p_page, '{}'::jsonb)
           END,
           t.enabled_pages,
           t.label
      FROM project_share_tokens t
     WHERE t.token = p_token;
END;
$$;


ALTER FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_url text := current_setting('app.send_push_url', true);
  v_key text := current_setting('app.send_push_key', true);
  v_link text := 'captivdesk://creneau/' || p_creneau_id::text;
begin
  if p_user_ids is null or array_length(p_user_ids, 1) is null then
    return;
  end if;

  if v_url is null or v_url = '' then
    -- Fallback : in-app uniquement (Realtime), pas de push système
    insert into notifications (user_id, type, titre, corps, deep_link, data, envoye_at)
    select uid, p_type, p_titre, p_corps, v_link,
           jsonb_build_object('creneau_id', p_creneau_id), now()
    from unnest(p_user_ids) as uid;
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || coalesce(v_key, '')
    ),
    body := jsonb_build_object(
      'user_ids', to_jsonb(p_user_ids),
      'type', p_type,
      'titre', p_titre,
      'corps', p_corps,
      'deep_link', v_link,
      'data', jsonb_build_object('creneau_id', p_creneau_id)
    )
  );
end $$;


ALTER FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") IS 'Dispatch notif créneau : send-push via pg_net si app.send_push_url configuré, sinon log direct (in-app).';



CREATE OR REPLACE FUNCTION "public"."_share_token_resolve"("p_token" "text") RETURNS TABLE("project_id" "uuid", "config" "jsonb")
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  RETURN QUERY
    SELECT t.project_id, t.config
      FROM livrable_share_tokens t
     WHERE t.token = p_token
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid or expired token' USING ERRCODE = '28000';
  END IF;
END;
$$;


ALTER FUNCTION "public"."_share_token_resolve"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."auto_attach_creator_to_project"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO project_access (user_id, project_id, added_by)
    VALUES (NEW.created_by, NEW.id, NEW.created_by)
    ON CONFLICT (user_id, project_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."auto_attach_creator_to_project"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT
    -- ⚠️ Garde-fou multi-tenant : le projet doit appartenir à l'org du user
    EXISTS (SELECT 1 FROM projects p WHERE p.id = pid AND p.org_id = get_user_org_id())
    AND
    CASE
      WHEN is_admin() THEN TRUE
      WHEN current_user_role() IN ('charge_prod','coordinateur')
           AND is_project_member(pid) THEN TRUE
      WHEN current_user_role() = 'prestataire'
           AND is_project_member(pid) THEN
        COALESCE(
          (SELECT can_edit FROM project_access_permissions
             WHERE user_id = auth.uid() AND project_id = pid AND outil_key = outil),
          (SELECT mtp.can_edit
             FROM metier_template_permissions mtp
             JOIN project_access pa
               ON pa.metier_template_id = mtp.template_id
             WHERE pa.user_id = auth.uid()
               AND pa.project_id = pid
               AND mtp.outil_key = outil),
          FALSE
        )
      ELSE FALSE
    END
$$;


ALTER FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") IS 'MT-0.3 : résolution template + override pour écriture d''un outil sur un projet, avec garde-fou multi-tenant.';



CREATE OR REPLACE FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT
    -- ⚠️ Garde-fou multi-tenant : le projet doit appartenir à l'org du user
    EXISTS (SELECT 1 FROM projects p WHERE p.id = pid AND p.org_id = get_user_org_id())
    AND
    CASE
      WHEN is_admin() THEN TRUE
      -- Les internes attachés bypassent les permissions outil
      WHEN current_user_role() IN ('charge_prod','coordinateur')
           AND is_project_member(pid) THEN TRUE
      -- Prestataires : override projet d'abord, template ensuite
      WHEN current_user_role() = 'prestataire'
           AND is_project_member(pid) THEN
        COALESCE(
          (SELECT can_read FROM project_access_permissions
             WHERE user_id = auth.uid() AND project_id = pid AND outil_key = outil),
          (SELECT mtp.can_read
             FROM metier_template_permissions mtp
             JOIN project_access pa
               ON pa.metier_template_id = mtp.template_id
             WHERE pa.user_id = auth.uid()
               AND pa.project_id = pid
               AND mtp.outil_key = outil),
          FALSE
        )
      ELSE FALSE
    END
$$;


ALTER FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") IS 'MT-0.3 : résolution template + override pour lecture d''un outil sur un projet, avec garde-fou multi-tenant.';



CREATE OR REPLACE FUNCTION "public"."can_see_project"("pid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = pid AND p.org_id = get_user_org_id()  -- ⚠️ Garde-fou MT
    )
    AND (is_admin() OR is_project_member(pid))
$$;


ALTER FUNCTION "public"."can_see_project"("pid" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_see_project"("pid" "uuid") IS 'MT-0.3 : TRUE si le projet appartient à l''org du user ET (user admin OU attaché au projet). Garde-fou multi-tenant.';



CREATE OR REPLACE FUNCTION "public"."can_see_project_finance"("pid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = pid AND p.org_id = get_user_org_id()  -- ⚠️ Garde-fou MT
    )
    AND (
      is_admin()
      OR (current_user_role() = 'charge_prod' AND is_project_member(pid))
    )
$$;


ALTER FUNCTION "public"."can_see_project_finance"("pid" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."can_see_project_finance"("pid" "uuid") IS 'MT-0.3 : TRUE si le projet appartient à l''org du user ET (admin OU charge_prod attaché). Garde-fou multi-tenant.';



CREATE OR REPLACE FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id     uuid;
  v_token_phase    text;
  v_anchor_version uuid;
  v_new_id         uuid;
  v_clean_body     text;
  v_clean_name     text;
  v_clean_kind     text;
  v_now            timestamptz;
BEGIN
  v_version_id  := _check_token_get_version_id(p_token);
  v_token_phase := _check_token_get_phase(p_token);

  IF (p_item_id IS NOT NULL) = (p_block_id IS NOT NULL) THEN
    RAISE EXCEPTION 'exactement un ancrage (item_id XOR block_id) requis' USING ERRCODE = '22023';
  END IF;

  v_clean_kind := COALESCE(NULLIF(trim(p_kind), ''), 'note');
  IF v_clean_kind NOT IN ('probleme', 'note', 'rendu') THEN
    RAISE EXCEPTION 'kind invalide (probleme|note|rendu attendu)' USING ERRCODE = '22023';
  END IF;

  -- Cohérence phase / kind
  IF v_clean_kind = 'rendu' AND v_token_phase <> 'rendu' THEN
    RAISE EXCEPTION 'kind=rendu requires a rendu-phase token (token scope = %)', v_token_phase
      USING ERRCODE = '42501';
  END IF;
  IF v_clean_kind IN ('probleme', 'note') AND v_token_phase <> 'essais' THEN
    RAISE EXCEPTION 'kind=% requires an essais-phase token (token scope = %)', v_clean_kind, v_token_phase
      USING ERRCODE = '42501';
  END IF;

  -- Résout la version de l'ancrage et vérifie qu'elle == version du token
  IF p_item_id IS NOT NULL THEN
    SELECT mb.version_id INTO v_anchor_version
      FROM matos_items mi
      JOIN matos_blocks mb ON mb.id = mi.block_id
     WHERE mi.id = p_item_id;
    IF v_anchor_version IS NULL THEN
      RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT version_id INTO v_anchor_version
      FROM matos_blocks WHERE id = p_block_id;
    IF v_anchor_version IS NULL THEN
      RAISE EXCEPTION 'bloc introuvable' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_anchor_version <> v_version_id THEN
    RAISE EXCEPTION 'ancrage hors de cette version' USING ERRCODE = '22023';
  END IF;

  v_clean_body := NULLIF(trim(p_body), '');
  IF v_clean_body IS NULL THEN
    RAISE EXCEPTION 'body required' USING ERRCODE = '23502';
  END IF;

  v_clean_name := COALESCE(NULLIF(trim(p_user_name), ''), 'Anonyme');

  INSERT INTO matos_item_comments (item_id, block_id, kind, body, author_id, author_name)
  VALUES (p_item_id, p_block_id, v_clean_kind, v_clean_body, NULL, v_clean_name)
  RETURNING id, created_at INTO v_new_id, v_now;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'item_id', p_item_id,
    'block_id', p_block_id,
    'kind', v_clean_kind,
    'body', v_clean_body,
    'author_id', NULL,
    'author_name', v_clean_name,
    'created_at', v_now
  );
END;
$$;


ALTER FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_anchor_version uuid;
  v_user_name      text;
  v_new_id         uuid;
  v_clean_body     text;
  v_clean_kind     text;
  v_now            timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  IF (p_item_id IS NOT NULL) = (p_block_id IS NOT NULL) THEN
    RAISE EXCEPTION 'exactement un ancrage (item_id XOR block_id) requis' USING ERRCODE = '22023';
  END IF;

  v_clean_kind := COALESCE(NULLIF(trim(p_kind), ''), 'note');
  IF v_clean_kind NOT IN ('probleme', 'note', 'rendu') THEN
    RAISE EXCEPTION 'kind invalide (probleme|note|rendu attendu)' USING ERRCODE = '22023';
  END IF;

  IF p_item_id IS NOT NULL THEN
    SELECT mb.version_id INTO v_anchor_version
      FROM matos_items mi
      JOIN matos_blocks mb ON mb.id = mi.block_id
     WHERE mi.id = p_item_id;
    IF v_anchor_version IS NULL THEN
      RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
    END IF;
  ELSE
    SELECT version_id INTO v_anchor_version
      FROM matos_blocks WHERE id = p_block_id;
    IF v_anchor_version IS NULL THEN
      RAISE EXCEPTION 'bloc introuvable' USING ERRCODE = '22023';
    END IF;
  END IF;

  PERFORM _check_authed_gate_edit(v_anchor_version);

  v_clean_body := NULLIF(trim(p_body), '');
  IF v_clean_body IS NULL THEN
    RAISE EXCEPTION 'body required' USING ERRCODE = '23502';
  END IF;

  v_user_name := _check_authed_user_name();

  INSERT INTO matos_item_comments (item_id, block_id, kind, body, author_id, author_name)
  VALUES (p_item_id, p_block_id, v_clean_kind, v_clean_body, auth.uid(), v_user_name)
  RETURNING id, created_at INTO v_new_id, v_now;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'item_id', p_item_id,
    'block_id', p_block_id,
    'kind', v_clean_kind,
    'body', v_clean_body,
    'author_id', auth.uid(),
    'author_name', v_user_name,
    'created_at', v_now
  );
END;
$$;


ALTER FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id      uuid;
  v_block_version   uuid;
  v_project_org_id  uuid;
  v_loueur_org_id   uuid;
  v_loueur_is_matos boolean;
  v_new_id          uuid;
  v_pivot_id        uuid := NULL;
  v_next_sort       integer;
  v_clean_desig     text;
BEGIN
  v_version_id := _check_token_get_version_id(p_token);

  SELECT version_id INTO v_block_version
    FROM matos_blocks WHERE id = p_block_id;
  IF v_block_version IS NULL OR v_block_version <> v_version_id THEN
    RAISE EXCEPTION 'block not in this version' USING ERRCODE = '22023';
  END IF;

  v_clean_desig := NULLIF(trim(p_designation), '');
  IF v_clean_desig IS NULL THEN
    RAISE EXCEPTION 'designation required' USING ERRCODE = '23502';
  END IF;

  -- Validation loueur (si fourni) : même org que le projet + is_loueur_matos.
  IF p_loueur_id IS NOT NULL THEN
    SELECT p.org_id INTO v_project_org_id
      FROM matos_versions mv
      JOIN projects p ON p.id = mv.project_id
     WHERE mv.id = v_version_id;

    SELECT f.org_id, f.is_loueur_matos
      INTO v_loueur_org_id, v_loueur_is_matos
      FROM fournisseurs f
     WHERE f.id = p_loueur_id;

    IF v_loueur_org_id IS NULL THEN
      RAISE EXCEPTION 'loueur introuvable' USING ERRCODE = '22023';
    END IF;
    IF v_loueur_org_id <> v_project_org_id THEN
      RAISE EXCEPTION 'loueur hors org du projet' USING ERRCODE = '22023';
    END IF;
    IF COALESCE(v_loueur_is_matos, false) = false THEN
      RAISE EXCEPTION 'fournisseur non marqué loueur matos' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT COALESCE(MAX(sort_order), 0) + 1 INTO v_next_sort
    FROM matos_items WHERE block_id = p_block_id;

  INSERT INTO matos_items (
    block_id, designation, quantite,
    added_during_check, added_by, added_by_name, added_at,
    sort_order
  ) VALUES (
    p_block_id,
    v_clean_desig,
    GREATEST(COALESCE(p_quantite, 1), 1),
    true,
    NULL,
    NULLIF(trim(p_user_name), ''),
    now(),
    v_next_sort
  )
  RETURNING id INTO v_new_id;

  -- Insertion pivot loueur si demandé.
  IF p_loueur_id IS NOT NULL THEN
    INSERT INTO matos_item_loueurs (item_id, loueur_id, numero_reference, sort_order)
    VALUES (v_new_id, p_loueur_id, NULL, 0)
    RETURNING id INTO v_pivot_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'item_loueur_id', v_pivot_id,
    'loueur_id', p_loueur_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_block_version_id uuid;
  v_project_org_id   uuid;
  v_loueur_org_id    uuid;
  v_loueur_is_matos  boolean;
  v_user_name        text;
  v_new_id           uuid;
  v_pivot_id         uuid := NULL;
  v_next_sort        integer;
  v_clean_desig      text;
BEGIN
  SELECT version_id INTO v_block_version_id
    FROM matos_blocks WHERE id = p_block_id;
  IF v_block_version_id IS NULL THEN
    RAISE EXCEPTION 'bloc introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM _check_authed_gate_edit(v_block_version_id);

  v_clean_desig := NULLIF(trim(p_designation), '');
  IF v_clean_desig IS NULL THEN
    RAISE EXCEPTION 'designation required' USING ERRCODE = '23502';
  END IF;

  IF p_loueur_id IS NOT NULL THEN
    SELECT p.org_id INTO v_project_org_id
      FROM matos_versions mv
      JOIN projects p ON p.id = mv.project_id
     WHERE mv.id = v_block_version_id;

    SELECT f.org_id, f.is_loueur_matos
      INTO v_loueur_org_id, v_loueur_is_matos
      FROM fournisseurs f
     WHERE f.id = p_loueur_id;

    IF v_loueur_org_id IS NULL THEN
      RAISE EXCEPTION 'loueur introuvable' USING ERRCODE = '22023';
    END IF;
    IF v_loueur_org_id <> v_project_org_id THEN
      RAISE EXCEPTION 'loueur hors org du projet' USING ERRCODE = '22023';
    END IF;
    IF COALESCE(v_loueur_is_matos, false) = false THEN
      RAISE EXCEPTION 'fournisseur non marqué loueur matos' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_user_name := _check_authed_user_name();

  SELECT COALESCE(MAX(sort_order), 0) + 1 INTO v_next_sort
    FROM matos_items WHERE block_id = p_block_id;

  INSERT INTO matos_items (
    block_id, designation, quantite,
    added_during_check, added_by, added_by_name, added_at,
    sort_order
  ) VALUES (
    p_block_id,
    v_clean_desig,
    GREATEST(COALESCE(p_quantite, 1), 1),
    true,
    auth.uid(),
    v_user_name,
    now(),
    v_next_sort
  )
  RETURNING id INTO v_new_id;

  IF p_loueur_id IS NOT NULL THEN
    INSERT INTO matos_item_loueurs (item_id, loueur_id, numero_reference, sort_order)
    VALUES (v_new_id, p_loueur_id, NULL, 0)
    RETURNING id INTO v_pivot_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'item_loueur_id', v_pivot_id,
    'loueur_id', p_loueur_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id      uuid;
  v_numero          integer;
  v_title           text;
  v_clean_user_name text;
  v_attachment_id   uuid;
BEGIN
  -- 1. Valide le token et récupère la version
  v_version_id := _check_token_get_version_id(p_token);
  v_clean_user_name := NULLIF(trim(p_user_name), '');

  -- 2. Récupère le numéro de version pour le title de l'attachment
  SELECT numero INTO v_numero FROM matos_versions WHERE id = v_version_id;
  v_title := 'Bilan essais V' || COALESCE(v_numero::text, '?');

  -- 3. Pose / met à jour les champs clôture sur la version
  UPDATE matos_versions
     SET closed_at          = now(),
         closed_by          = NULL,  -- anon — côté authenticated un admin update direct via RLS
         closed_by_name     = v_clean_user_name,
         bilan_archive_path = COALESCE(p_archive_path, bilan_archive_path)
   WHERE id = v_version_id;

  -- 4. Si une archive a été uploadée, on enregistre la pièce jointe. Une
  --    ligne par clôture (pas d'UPSERT — on veut l'historique). L'UI peut
  --    filtrer pour n'afficher que la plus récente via title like 'Bilan%'.
  IF p_archive_path IS NOT NULL THEN
    INSERT INTO matos_version_attachments (
      version_id, title, filename, storage_path,
      size_bytes, mime_type, uploaded_by, uploaded_by_name
    ) VALUES (
      v_version_id, v_title,
      COALESCE(NULLIF(trim(p_archive_filename), ''), 'bilan.zip'),
      p_archive_path,
      p_archive_size_bytes,
      COALESCE(NULLIF(trim(p_archive_mime), ''), 'application/zip'),
      NULL,
      v_clean_user_name
    )
    RETURNING id INTO v_attachment_id;
  END IF;

  -- 5. Retour : snapshot des champs nouvellement posés + id de la pièce jointe
  RETURN jsonb_build_object(
    'version_id', v_version_id,
    'closed_at', (SELECT closed_at FROM matos_versions WHERE id = v_version_id),
    'closed_by_name', v_clean_user_name,
    'bilan_archive_path', (SELECT bilan_archive_path FROM matos_versions WHERE id = v_version_id),
    'attachment_id', v_attachment_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_numero        integer;
  v_title         text;
  v_user_name     text;
  v_attachment_id uuid;
BEGIN
  PERFORM _check_authed_gate_edit(p_version_id);

  v_user_name := _check_authed_user_name();

  SELECT numero INTO v_numero FROM matos_versions WHERE id = p_version_id;
  v_title := 'Bilan essais V' || COALESCE(v_numero::text, '?');

  UPDATE matos_versions
     SET closed_at          = now(),
         closed_by          = auth.uid(),
         closed_by_name     = v_user_name,
         bilan_archive_path = COALESCE(p_archive_path, bilan_archive_path)
   WHERE id = p_version_id;

  IF p_archive_path IS NOT NULL THEN
    INSERT INTO matos_version_attachments (
      version_id, title, filename, storage_path,
      size_bytes, mime_type, uploaded_by, uploaded_by_name
    ) VALUES (
      p_version_id, v_title,
      COALESCE(NULLIF(trim(p_archive_filename), ''), 'bilan.zip'),
      p_archive_path,
      p_archive_size_bytes,
      COALESCE(NULLIF(trim(p_archive_mime), ''), 'application/zip'),
      auth.uid(),
      v_user_name
    )
    RETURNING id INTO v_attachment_id;
  END IF;

  RETURN jsonb_build_object(
    'version_id', p_version_id,
    'closed_at', (SELECT closed_at FROM matos_versions WHERE id = p_version_id),
    'closed_by_name', v_user_name,
    'bilan_archive_path', (SELECT bilan_archive_path FROM matos_versions WHERE id = p_version_id),
    'attachment_id', v_attachment_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id      uuid;
  v_token_phase     text;
  v_numero          integer;
  v_title           text;
  v_clean_user_name text;
  v_attachment_id   uuid;
BEGIN
  v_version_id  := _check_token_get_version_id(p_token);
  v_token_phase := _check_token_get_phase(p_token);

  IF v_token_phase <> 'rendu' THEN
    RAISE EXCEPTION 'close_rendu requires a rendu-phase token (token scope = %)', v_token_phase
      USING ERRCODE = '42501';
  END IF;

  v_clean_user_name := NULLIF(trim(p_user_name), '');

  SELECT numero INTO v_numero FROM matos_versions WHERE id = v_version_id;
  v_title := 'Bon de retour V' || COALESCE(v_numero::text, '?');

  UPDATE matos_versions
     SET rendu_closed_at         = now(),
         rendu_closed_by         = NULL,
         rendu_closed_by_name    = v_clean_user_name,
         bon_retour_archive_path = COALESCE(p_archive_path, bon_retour_archive_path)
   WHERE id = v_version_id;

  IF p_archive_path IS NOT NULL THEN
    INSERT INTO matos_version_attachments (
      version_id, title, filename, storage_path,
      size_bytes, mime_type, uploaded_by, uploaded_by_name
    ) VALUES (
      v_version_id, v_title,
      COALESCE(NULLIF(trim(p_archive_filename), ''), 'bon-retour.pdf'),
      p_archive_path,
      p_archive_size_bytes,
      COALESCE(NULLIF(trim(p_archive_mime), ''), 'application/pdf'),
      NULL,
      v_clean_user_name
    )
    RETURNING id INTO v_attachment_id;
  END IF;

  RETURN jsonb_build_object(
    'version_id', v_version_id,
    'rendu_closed_at', (SELECT rendu_closed_at FROM matos_versions WHERE id = v_version_id),
    'rendu_closed_by_name', v_clean_user_name,
    'bon_retour_archive_path', (SELECT bon_retour_archive_path FROM matos_versions WHERE id = v_version_id),
    'attachment_id', v_attachment_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_numero        integer;
  v_title         text;
  v_user_name     text;
  v_attachment_id uuid;
BEGIN
  PERFORM _check_authed_gate_edit(p_version_id);

  v_user_name := _check_authed_user_name();

  SELECT numero INTO v_numero FROM matos_versions WHERE id = p_version_id;
  v_title := 'Bon de retour V' || COALESCE(v_numero::text, '?');

  UPDATE matos_versions
     SET rendu_closed_at         = now(),
         rendu_closed_by         = auth.uid(),
         rendu_closed_by_name    = v_user_name,
         bon_retour_archive_path = COALESCE(p_archive_path, bon_retour_archive_path)
   WHERE id = p_version_id;

  IF p_archive_path IS NOT NULL THEN
    INSERT INTO matos_version_attachments (
      version_id, title, filename, storage_path,
      size_bytes, mime_type, uploaded_by, uploaded_by_name
    ) VALUES (
      p_version_id, v_title,
      COALESCE(NULLIF(trim(p_archive_filename), ''), 'bon-retour.pdf'),
      p_archive_path,
      p_archive_size_bytes,
      COALESCE(NULLIF(trim(p_archive_mime), ''), 'application/pdf'),
      auth.uid(),
      v_user_name
    )
    RETURNING id INTO v_attachment_id;
  END IF;

  RETURN jsonb_build_object(
    'version_id', p_version_id,
    'rendu_closed_at', (SELECT rendu_closed_at FROM matos_versions WHERE id = p_version_id),
    'rendu_closed_by_name', v_user_name,
    'bon_retour_archive_path', (SELECT bon_retour_archive_path FROM matos_versions WHERE id = p_version_id),
    'attachment_id', v_attachment_id
  );
END;
$$;


ALTER FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id   uuid;
  v_item_version uuid;
  v_is_additif   boolean;
BEGIN
  v_version_id := _check_token_get_version_id(p_token);

  SELECT mb.version_id, mi.added_during_check
    INTO v_item_version, v_is_additif
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version IS NULL OR v_item_version <> v_version_id THEN
    RAISE EXCEPTION 'item not in this version' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_additif THEN
    RAISE EXCEPTION 'only additifs (added_during_check=true) can be hard-deleted; use check_action_set_removed for base items'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM matos_items WHERE id = p_item_id;

  RETURN jsonb_build_object('item_id', p_item_id, 'deleted', true);
END;
$$;


ALTER FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_item_version_id uuid;
  v_is_additif      boolean;
BEGIN
  SELECT mb.version_id, mi.added_during_check
    INTO v_item_version_id, v_is_additif
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version_id IS NULL THEN
    RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM _check_authed_gate_edit(v_item_version_id);

  IF NOT v_is_additif THEN
    RAISE EXCEPTION 'only additifs (added_during_check=true) can be hard-deleted; use check_action_set_removed for base items'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM matos_items WHERE id = p_item_id;

  RETURN jsonb_build_object('item_id', p_item_id, 'deleted', true);
END;
$$;


ALTER FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id uuid;
  v_item_version uuid;
BEGIN
  v_version_id := _check_token_get_version_id(p_token);

  IF p_flag NOT IN ('ok', 'attention', 'probleme') THEN
    RAISE EXCEPTION 'invalid flag' USING ERRCODE = '22023';
  END IF;

  SELECT mb.version_id INTO v_item_version
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version IS NULL OR v_item_version <> v_version_id THEN
    RAISE EXCEPTION 'item not in this version' USING ERRCODE = '22023';
  END IF;

  UPDATE matos_items SET flag = p_flag WHERE id = p_item_id;

  RETURN jsonb_build_object('item_id', p_item_id, 'flag', p_flag);
END;
$$;


ALTER FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_item_version_id uuid;
BEGIN
  IF p_flag NOT IN ('ok', 'attention', 'probleme') THEN
    RAISE EXCEPTION 'invalid flag' USING ERRCODE = '22023';
  END IF;

  SELECT mb.version_id INTO v_item_version_id
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version_id IS NULL THEN
    RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM _check_authed_gate_edit(v_item_version_id);

  UPDATE matos_items SET flag = p_flag WHERE id = p_item_id;

  RETURN jsonb_build_object('item_id', p_item_id, 'flag', p_flag);
END;
$$;


ALTER FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id   uuid;
  v_item_version uuid;
  v_clean_reason text;
  v_clean_name   text;
BEGIN
  v_version_id := _check_token_get_version_id(p_token);

  -- Vérifie que l'item appartient à la version du token.
  SELECT mb.version_id INTO v_item_version
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version IS NULL OR v_item_version <> v_version_id THEN
    RAISE EXCEPTION 'item not in this version' USING ERRCODE = '22023';
  END IF;

  IF p_removed THEN
    v_clean_reason := NULLIF(trim(p_reason), '');
    v_clean_name   := NULLIF(trim(p_user_name), '');
    UPDATE matos_items
       SET removed_at       = now(),
           removed_by       = NULL,  -- anon
           removed_by_name  = v_clean_name,
           removed_reason   = v_clean_reason
     WHERE id = p_item_id;
  ELSE
    UPDATE matos_items
       SET removed_at       = NULL,
           removed_by       = NULL,
           removed_by_name  = NULL,
           removed_reason   = NULL
     WHERE id = p_item_id;
  END IF;

  RETURN jsonb_build_object(
    'item_id', p_item_id,
    'removed_at', (SELECT removed_at      FROM matos_items WHERE id = p_item_id),
    'removed_by_name', (SELECT removed_by_name FROM matos_items WHERE id = p_item_id),
    'removed_reason',  (SELECT removed_reason  FROM matos_items WHERE id = p_item_id)
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_item_version_id uuid;
  v_user_name       text;
  v_clean_reason    text;
BEGIN
  SELECT mb.version_id INTO v_item_version_id
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version_id IS NULL THEN
    RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM _check_authed_gate_edit(v_item_version_id);

  IF p_removed THEN
    v_clean_reason := NULLIF(trim(p_reason), '');
    v_user_name    := _check_authed_user_name();
    UPDATE matos_items
       SET removed_at      = now(),
           removed_by      = auth.uid(),
           removed_by_name = v_user_name,
           removed_reason  = v_clean_reason
     WHERE id = p_item_id;
  ELSE
    UPDATE matos_items
       SET removed_at      = NULL,
           removed_by      = NULL,
           removed_by_name = NULL,
           removed_reason  = NULL
     WHERE id = p_item_id;
  END IF;

  RETURN jsonb_build_object(
    'item_id', p_item_id,
    'removed_at',      (SELECT removed_at      FROM matos_items WHERE id = p_item_id),
    'removed_by_name', (SELECT removed_by_name FROM matos_items WHERE id = p_item_id),
    'removed_reason',  (SELECT removed_reason  FROM matos_items WHERE id = p_item_id)
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id  uuid;
  v_token_phase text;
  v_body        text;
BEGIN
  v_version_id  := _check_token_get_version_id(p_token);
  v_token_phase := _check_token_get_phase(p_token);

  IF v_token_phase <> 'rendu' THEN
    RAISE EXCEPTION 'set_rendu_feedback requires a rendu-phase token (token scope = %)', v_token_phase
      USING ERRCODE = '42501';
  END IF;

  -- body NULL → chaîne vide (le front peut clear le champ)
  v_body := COALESCE(p_body, '');

  UPDATE matos_versions
     SET rendu_feedback = v_body
   WHERE id = v_version_id;

  RETURN jsonb_build_object(
    'version_id', v_version_id,
    'rendu_feedback', v_body
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_body text;
BEGIN
  PERFORM _check_authed_gate_edit(p_version_id);

  v_body := COALESCE(p_body, '');

  UPDATE matos_versions
     SET rendu_feedback = v_body
   WHERE id = p_version_id;

  RETURN jsonb_build_object(
    'version_id', p_version_id,
    'rendu_feedback', v_body
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id  uuid;
  v_token_phase text;
  v_body        text;
  v_row_id      uuid;
BEGIN
  v_version_id  := _check_token_get_version_id(p_token);
  v_token_phase := _check_token_get_phase(p_token);

  IF v_token_phase <> 'rendu' THEN
    RAISE EXCEPTION 'set_rendu_feedback_loueur requires a rendu-phase token (token scope = %)', v_token_phase
      USING ERRCODE = '42501';
  END IF;

  IF p_loueur_id IS NULL THEN
    RAISE EXCEPTION 'loueur_id is required' USING ERRCODE = '22023';
  END IF;

  -- Vérifie que le loueur est bien un fournisseur (pas d'id orphelin)
  IF NOT EXISTS (SELECT 1 FROM fournisseurs WHERE id = p_loueur_id) THEN
    RAISE EXCEPTION 'loueur introuvable' USING ERRCODE = '22023';
  END IF;

  v_body := COALESCE(p_body, '');

  INSERT INTO matos_version_loueur_infos (
    version_id, loueur_id, infos_logistique, rendu_feedback, updated_by
  ) VALUES (
    v_version_id, p_loueur_id, '', v_body, NULL
  )
  ON CONFLICT (version_id, loueur_id) DO UPDATE
    SET rendu_feedback = EXCLUDED.rendu_feedback,
        updated_at     = now(),
        updated_by     = NULL
  RETURNING id INTO v_row_id;

  RETURN jsonb_build_object(
    'id', v_row_id,
    'version_id', v_version_id,
    'loueur_id', p_loueur_id,
    'rendu_feedback', v_body
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_body   text;
  v_row_id uuid;
  v_user   uuid;
BEGIN
  PERFORM _check_authed_gate_edit(p_version_id);

  IF p_loueur_id IS NULL THEN
    RAISE EXCEPTION 'loueur_id is required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM fournisseurs WHERE id = p_loueur_id) THEN
    RAISE EXCEPTION 'loueur introuvable' USING ERRCODE = '22023';
  END IF;

  v_body := COALESCE(p_body, '');
  v_user := auth.uid();

  INSERT INTO matos_version_loueur_infos (
    version_id, loueur_id, infos_logistique, rendu_feedback, updated_by
  ) VALUES (
    p_version_id, p_loueur_id, '', v_body, v_user
  )
  ON CONFLICT (version_id, loueur_id) DO UPDATE
    SET rendu_feedback = EXCLUDED.rendu_feedback,
        updated_at     = now(),
        updated_by     = v_user
  RETURNING id INTO v_row_id;

  RETURN jsonb_build_object(
    'id', v_row_id,
    'version_id', p_version_id,
    'loueur_id', p_loueur_id,
    'rendu_feedback', v_body
  );
END;
$$;


ALTER FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text" DEFAULT 'essais'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id         uuid;
  v_token_phase        text;
  v_item_version       uuid;
  v_is_checked         boolean;
  v_new_checked_at     timestamptz;
  v_new_checked_by_name text;
BEGIN
  v_version_id  := _check_token_get_version_id(p_token);
  v_token_phase := _check_token_get_phase(p_token);

  IF p_phase NOT IN ('essais', 'rendu') THEN
    RAISE EXCEPTION 'invalid phase (essais|rendu attendu)' USING ERRCODE = '22023';
  END IF;
  IF v_token_phase <> p_phase THEN
    RAISE EXCEPTION 'phase mismatch (token scope = %, requested = %)', v_token_phase, p_phase
      USING ERRCODE = '42501';
  END IF;

  -- Vérifie que l'item appartient à la version du token
  SELECT mb.version_id INTO v_item_version
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version IS NULL OR v_item_version <> v_version_id THEN
    RAISE EXCEPTION 'item not in this version' USING ERRCODE = '22023';
  END IF;

  IF p_phase = 'essais' THEN
    SELECT (pre_check_at IS NOT NULL) INTO v_is_checked
      FROM matos_items WHERE id = p_item_id;

    IF v_is_checked THEN
      UPDATE matos_items
         SET pre_check_at      = NULL,
             pre_check_by      = NULL,
             pre_check_by_name = NULL
       WHERE id = p_item_id
       RETURNING pre_check_at, pre_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    ELSE
      UPDATE matos_items
         SET pre_check_at      = now(),
             pre_check_by      = NULL,
             pre_check_by_name = NULLIF(trim(p_user_name), '')
       WHERE id = p_item_id
       RETURNING pre_check_at, pre_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    END IF;

    RETURN jsonb_build_object(
      'item_id', p_item_id,
      'phase', 'essais',
      'pre_check_at', v_new_checked_at,
      'pre_check_by_name', v_new_checked_by_name
    );
  ELSE
    -- phase = 'rendu' → toggle post_check_*
    SELECT (post_check_at IS NOT NULL) INTO v_is_checked
      FROM matos_items WHERE id = p_item_id;

    IF v_is_checked THEN
      UPDATE matos_items
         SET post_check_at      = NULL,
             post_check_by      = NULL,
             post_check_by_name = NULL
       WHERE id = p_item_id
       RETURNING post_check_at, post_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    ELSE
      UPDATE matos_items
         SET post_check_at      = now(),
             post_check_by      = NULL,
             post_check_by_name = NULLIF(trim(p_user_name), '')
       WHERE id = p_item_id
       RETURNING post_check_at, post_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    END IF;

    RETURN jsonb_build_object(
      'item_id', p_item_id,
      'phase', 'rendu',
      'post_check_at', v_new_checked_at,
      'post_check_by_name', v_new_checked_by_name
    );
  END IF;
END;
$$;


ALTER FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text" DEFAULT 'essais'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_item_version_id    uuid;
  v_is_checked         boolean;
  v_user_name          text;
  v_new_checked_at     timestamptz;
  v_new_checked_by_name text;
BEGIN
  IF p_phase NOT IN ('essais', 'rendu') THEN
    RAISE EXCEPTION 'invalid phase (essais|rendu attendu)' USING ERRCODE = '22023';
  END IF;

  SELECT mb.version_id INTO v_item_version_id
    FROM matos_items mi
    JOIN matos_blocks mb ON mb.id = mi.block_id
   WHERE mi.id = p_item_id;
  IF v_item_version_id IS NULL THEN
    RAISE EXCEPTION 'item introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM _check_authed_gate_edit(v_item_version_id);

  v_user_name := _check_authed_user_name();

  IF p_phase = 'essais' THEN
    SELECT (pre_check_at IS NOT NULL) INTO v_is_checked
      FROM matos_items WHERE id = p_item_id;

    IF v_is_checked THEN
      UPDATE matos_items
         SET pre_check_at      = NULL,
             pre_check_by      = NULL,
             pre_check_by_name = NULL
       WHERE id = p_item_id
       RETURNING pre_check_at, pre_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    ELSE
      UPDATE matos_items
         SET pre_check_at      = now(),
             pre_check_by      = auth.uid(),
             pre_check_by_name = v_user_name
       WHERE id = p_item_id
       RETURNING pre_check_at, pre_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    END IF;

    RETURN jsonb_build_object(
      'item_id', p_item_id,
      'phase', 'essais',
      'pre_check_at', v_new_checked_at,
      'pre_check_by_name', v_new_checked_by_name
    );
  ELSE
    SELECT (post_check_at IS NOT NULL) INTO v_is_checked
      FROM matos_items WHERE id = p_item_id;

    IF v_is_checked THEN
      UPDATE matos_items
         SET post_check_at      = NULL,
             post_check_by      = NULL,
             post_check_by_name = NULL
       WHERE id = p_item_id
       RETURNING post_check_at, post_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    ELSE
      UPDATE matos_items
         SET post_check_at      = now(),
             post_check_by      = auth.uid(),
             post_check_by_name = v_user_name
       WHERE id = p_item_id
       RETURNING post_check_at, post_check_by_name
            INTO v_new_checked_at, v_new_checked_by_name;
    END IF;

    RETURN jsonb_build_object(
      'item_id', p_item_id,
      'phase', 'rendu',
      'post_check_at', v_new_checked_at,
      'post_check_by_name', v_new_checked_by_name
    );
  END IF;
END;
$$;


ALTER FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_token_version_id  uuid;
  v_photo_version_id  uuid;
  v_photo_uploader    text;
  v_storage_path      text;
  v_clean_name        text;
BEGIN
  v_token_version_id := _check_token_get_version_id(p_token);

  SELECT version_id, uploaded_by_name, storage_path
    INTO v_photo_version_id, v_photo_uploader, v_storage_path
    FROM matos_item_photos
   WHERE id = p_photo_id;
  IF v_photo_version_id IS NULL THEN
    RAISE EXCEPTION 'photo introuvable' USING ERRCODE = '22023';
  END IF;

  IF v_photo_version_id <> v_token_version_id THEN
    RAISE EXCEPTION 'photo hors version du token' USING ERRCODE = '22023';
  END IF;

  v_clean_name := COALESCE(NULLIF(trim(p_user_name), ''), '');
  IF lower(v_clean_name) <> lower(COALESCE(v_photo_uploader, '')) THEN
    RAISE EXCEPTION 'seul l''uploader peut supprimer sa photo'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM matos_item_photos WHERE id = p_photo_id;

  RETURN jsonb_build_object(
    'id', p_photo_id,
    'storage_path', v_storage_path
  );
END;
$$;


ALTER FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_photo_version_id uuid;
  v_storage_path     text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT version_id, storage_path
    INTO v_photo_version_id, v_storage_path
    FROM matos_item_photos
   WHERE id = p_photo_id;
  IF v_photo_version_id IS NULL THEN
    RAISE EXCEPTION 'photo introuvable' USING ERRCODE = '22023';
  END IF;

  PERFORM _check_authed_gate_edit(v_photo_version_id);

  DELETE FROM matos_item_photos WHERE id = p_photo_id;

  RETURN jsonb_build_object(
    'id', p_photo_id,
    'storage_path', v_storage_path
  );
END;
$$;


ALTER FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_session_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_version_id uuid;
  v_project_id uuid;
  v_result     jsonb;
BEGIN
  v_version_id := _check_token_get_version_id(p_token);

  SELECT project_id INTO v_project_id
    FROM matos_versions WHERE id = v_version_id;

  SELECT jsonb_build_object(
    'version', (
      SELECT jsonb_build_object(
        'id', mv.id,
        'project_id', mv.project_id,
        'numero', mv.numero,
        'label', mv.label,
        'notes', mv.notes,
        'is_active', mv.is_active,
        -- NEW MAT-12 : champs de clôture
        'closed_at', mv.closed_at,
        'closed_by_name', mv.closed_by_name,
        'bilan_archive_path', mv.bilan_archive_path
      )
      FROM matos_versions mv WHERE mv.id = v_version_id
    ),
    'project', (
      SELECT jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'ref_projet', p.ref_projet
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mb.id,
          'titre', mb.titre,
          'couleur', mb.couleur,
          'affichage', mb.affichage,
          'sort_order', mb.sort_order
        ) ORDER BY mb.sort_order, mb.created_at
      )
      FROM matos_blocks mb WHERE mb.version_id = v_version_id
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mi.id,
          'block_id', mi.block_id,
          'materiel_bdd_id', mi.materiel_bdd_id,
          'label', mi.label,
          'designation', mi.designation,
          'quantite', mi.quantite,
          'remarques', mi.remarques,
          'flag', mi.flag,
          'pre_check_at', mi.pre_check_at,
          'pre_check_by', mi.pre_check_by,
          'pre_check_by_name', mi.pre_check_by_name,
          'added_during_check', mi.added_during_check,
          'added_by', mi.added_by,
          'added_by_name', mi.added_by_name,
          'added_at', mi.added_at,
          'removed_at', mi.removed_at,
          'removed_by_name', mi.removed_by_name,
          'removed_reason', mi.removed_reason,
          'sort_order', mi.sort_order
        ) ORDER BY mi.sort_order, mi.created_at
      )
      FROM matos_items mi
      JOIN matos_blocks mb ON mb.id = mi.block_id
      WHERE mb.version_id = v_version_id
    ), '[]'::jsonb),
    'loueurs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'nom', f.nom,
          'couleur', f.couleur
        )
      )
      FROM fournisseurs f
      WHERE f.id IN (
        SELECT DISTINCT mil.loueur_id
          FROM matos_item_loueurs mil
          JOIN matos_items mi  ON mi.id = mil.item_id
          JOIN matos_blocks mb ON mb.id = mi.block_id
         WHERE mb.version_id = v_version_id
      )
    ), '[]'::jsonb),
    'item_loueurs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mil.id,
          'item_id', mil.item_id,
          'loueur_id', mil.loueur_id,
          'numero_reference', mil.numero_reference,
          'sort_order', mil.sort_order
        )
      )
      FROM matos_item_loueurs mil
      JOIN matos_items  mi ON mi.id = mil.item_id
      JOIN matos_blocks mb ON mb.id = mi.block_id
      WHERE mb.version_id = v_version_id
    ), '[]'::jsonb),
    'comments', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mc.id,
          'item_id', mc.item_id,
          'body', mc.body,
          'author_id', mc.author_id,
          'author_name', mc.author_name,
          'created_at', mc.created_at
        ) ORDER BY mc.created_at
      )
      FROM matos_item_comments mc
      JOIN matos_items  mi ON mi.id = mc.item_id
      JOIN matos_blocks mb ON mb.id = mi.block_id
      WHERE mb.version_id = v_version_id
    ), '[]'::jsonb),
    'attachments', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ma.id,
          'title', ma.title,
          'filename', ma.filename,
          'storage_path', ma.storage_path,
          'size_bytes', ma.size_bytes,
          'mime_type', ma.mime_type,
          'uploaded_by_name', ma.uploaded_by_name,
          'created_at', ma.created_at
        ) ORDER BY ma.created_at
      )
      FROM matos_version_attachments ma
      WHERE ma.version_id = v_version_id
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."check_session_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT project_id INTO v_project_id
    FROM matos_versions WHERE id = p_version_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'version introuvable' USING ERRCODE = '22023';
  END IF;

  IF NOT can_read_outil(v_project_id, 'materiel') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN _check_fetch_bundle(p_version_id);
END;
$$;


ALTER FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_token_version_id uuid;
  v_photo_version_id uuid;
  v_photo_uploader   text;
  v_clean_caption    text;
  v_clean_name       text;
BEGIN
  v_token_version_id := _check_token_get_version_id(p_token);

  SELECT version_id, uploaded_by_name
    INTO v_photo_version_id, v_photo_uploader
    FROM matos_item_photos
   WHERE id = p_photo_id;
  IF v_photo_version_id IS NULL THEN
    RAISE EXCEPTION 'photo introuvable' USING ERRCODE = '22023';
  END IF;

  IF v_photo_version_id <> v_token_version_id THEN
    RAISE EXCEPTION 'photo hors version du token' USING ERRCODE = '22023';
  END IF;

  v_clean_name := COALESCE(NULLIF(trim(p_user_name), ''), '');
  IF lower(v_clean_name) <> lower(COALESCE(v_photo_uploader, '')) THEN
    RAISE EXCEPTION 'seul l''uploader peut modifier sa photo'
      USING ERRCODE = '42501';
  END IF;

  v_clean_caption := NULLIF(trim(p_caption), '');

  UPDATE matos_item_photos
     SET caption = v_clean_caption
   WHERE id = p_photo_id;

  RETURN jsonb_build_object(
    'id', p_photo_id,
    'caption', v_clean_caption
  );
END;
$$;


ALTER FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_photo_version_id uuid;
  v_clean_caption    text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT version_id INTO v_photo_version_id
    FROM matos_item_photos
   WHERE id = p_photo_id;
  IF v_photo_version_id IS NULL THEN
    RAISE EXCEPTION 'photo introuvable' USING ERRCODE = '22023';
  END IF;

  PERFORM _check_authed_gate_edit(v_photo_version_id);

  v_clean_caption := NULLIF(trim(p_caption), '');

  UPDATE matos_item_photos
     SET caption = v_clean_caption
   WHERE id = p_photo_id;

  RETURN jsonb_build_object(
    'id', p_photo_id,
    'caption', v_clean_caption
  );
END;
$$;


ALTER FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_token_version_id  uuid;
  v_token_phase       text;
  v_anchor_version_id uuid;
  v_anchor_block_id   uuid;
  v_clean_name        text;
  v_new_id            uuid;
  v_now               timestamptz;
BEGIN
  v_token_version_id := _check_token_get_version_id(p_token);
  v_token_phase      := _check_token_get_phase(p_token);

  IF p_kind NOT IN ('probleme', 'pack', 'retour') THEN
    RAISE EXCEPTION 'kind invalide : probleme|pack|retour attendu' USING ERRCODE = '22023';
  END IF;

  -- Cohérence phase / kind
  IF p_kind = 'retour' AND v_token_phase <> 'rendu' THEN
    RAISE EXCEPTION 'kind=retour requires a rendu-phase token (token scope = %)', v_token_phase
      USING ERRCODE = '42501';
  END IF;
  IF p_kind IN ('probleme', 'pack') AND v_token_phase <> 'essais' THEN
    RAISE EXCEPTION 'kind=% requires an essais-phase token (token scope = %)', p_kind, v_token_phase
      USING ERRCODE = '42501';
  END IF;

  SELECT r.version_id, r.block_id
    INTO v_anchor_version_id, v_anchor_block_id
    FROM _matos_photo_resolve_anchor(p_item_id, p_block_id) r;

  IF v_anchor_version_id <> v_token_version_id THEN
    RAISE EXCEPTION 'ancrage hors version du token' USING ERRCODE = '22023';
  END IF;

  IF split_part(p_storage_path, '/', 1) <> v_token_version_id::text THEN
    RAISE EXCEPTION 'storage_path invalide (préfixe version_id attendu)'
      USING ERRCODE = '22023';
  END IF;

  PERFORM _matos_photo_enforce_limit(p_item_id, p_block_id);

  v_clean_name := COALESCE(NULLIF(trim(p_user_name), ''), 'Anonyme');

  INSERT INTO matos_item_photos (
    version_id, item_id, block_id, kind,
    storage_path, mime_type, size_bytes, width, height, caption,
    uploaded_by, uploaded_by_name
  ) VALUES (
    v_token_version_id,
    p_item_id,
    p_block_id,
    p_kind,
    p_storage_path,
    NULLIF(trim(p_mime_type), ''),
    p_size_bytes,
    p_width,
    p_height,
    NULLIF(trim(p_caption), ''),
    NULL,
    v_clean_name
  )
  RETURNING id, created_at INTO v_new_id, v_now;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'version_id', v_token_version_id,
    'item_id', p_item_id,
    'block_id', p_block_id,
    'kind', p_kind,
    'storage_path', p_storage_path,
    'mime_type', NULLIF(trim(p_mime_type), ''),
    'size_bytes', p_size_bytes,
    'width', p_width,
    'height', p_height,
    'caption', NULLIF(trim(p_caption), ''),
    'uploaded_by', NULL,
    'uploaded_by_name', v_clean_name,
    'created_at', v_now
  );
END;
$$;


ALTER FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_anchor_version_id uuid;
  v_anchor_block_id   uuid;
  v_user_name         text;
  v_new_id            uuid;
  v_now               timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  IF p_kind NOT IN ('probleme', 'pack', 'retour') THEN
    RAISE EXCEPTION 'kind invalide : probleme|pack|retour attendu' USING ERRCODE = '22023';
  END IF;

  SELECT r.version_id, r.block_id
    INTO v_anchor_version_id, v_anchor_block_id
    FROM _matos_photo_resolve_anchor(p_item_id, p_block_id) r;

  PERFORM _check_authed_gate_edit(v_anchor_version_id);

  IF split_part(p_storage_path, '/', 1) <> v_anchor_version_id::text THEN
    RAISE EXCEPTION 'storage_path invalide (préfixe version_id attendu)'
      USING ERRCODE = '22023';
  END IF;

  PERFORM _matos_photo_enforce_limit(p_item_id, p_block_id);

  v_user_name := _check_authed_user_name();

  INSERT INTO matos_item_photos (
    version_id, item_id, block_id, kind,
    storage_path, mime_type, size_bytes, width, height, caption,
    uploaded_by, uploaded_by_name
  ) VALUES (
    v_anchor_version_id,
    p_item_id,
    p_block_id,
    p_kind,
    p_storage_path,
    NULLIF(trim(p_mime_type), ''),
    p_size_bytes,
    p_width,
    p_height,
    NULLIF(trim(p_caption), ''),
    auth.uid(),
    v_user_name
  )
  RETURNING id, created_at INTO v_new_id, v_now;

  RETURN jsonb_build_object(
    'id', v_new_id,
    'version_id', v_anchor_version_id,
    'item_id', p_item_id,
    'block_id', p_block_id,
    'kind', p_kind,
    'storage_path', p_storage_path,
    'mime_type', NULLIF(trim(p_mime_type), ''),
    'size_bytes', p_size_bytes,
    'width', p_width,
    'height', p_height,
    'caption', NULLIF(trim(p_caption), ''),
    'uploaded_by', auth.uid(),
    'uploaded_by_name', v_user_name,
    'created_at', v_now
  );
END;
$$;


ALTER FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."clone_metier_template"("source_id" "uuid") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org_id    uuid;
  v_caller_id uuid := auth.uid();
  v_role      text;
  v_new_id    uuid;
  src         metiers_template%ROWTYPE;
BEGIN
  -- Vérif appelant authentifié
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Vérif appelant admin
  SELECT role, org_id INTO v_role, v_org_id
    FROM profiles WHERE id = v_caller_id;
  IF v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only admins can clone templates';
  END IF;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Admin has no org';
  END IF;

  -- Lecture du template source
  SELECT * INTO src FROM metiers_template WHERE id = source_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source template not found';
  END IF;

  -- Le source doit être soit système soit appartenir à l'org de l'appelant
  IF src.org_id IS NOT NULL AND src.org_id <> v_org_id THEN
    RAISE EXCEPTION 'Cannot clone template from another org';
  END IF;

  -- Insert de la copie — si la key existe déjà pour l'org, on suffixe
  INSERT INTO metiers_template (org_id, key, label, description, icon, color, is_system, base_template_id)
  VALUES (
    v_org_id,
    -- key : si déjà utilisée par un template org, suffixe _copy
    CASE
      WHEN EXISTS (SELECT 1 FROM metiers_template WHERE org_id = v_org_id AND key = src.key)
        THEN src.key || '_' || substring(md5(random()::text) from 1 for 4)
      ELSE src.key
    END,
    src.label,
    src.description,
    src.icon,
    src.color,
    false,
    source_id
  )
  RETURNING id INTO v_new_id;

  -- Copie des permissions
  INSERT INTO metier_template_permissions (template_id, outil_key, can_read, can_comment, can_edit)
  SELECT v_new_id, outil_key, can_read, can_comment, can_edit
    FROM metier_template_permissions
   WHERE template_id = source_id;

  RETURN v_new_id;
END;
$$;


ALTER FUNCTION "public"."clone_metier_template"("source_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text" DEFAULT 'prospect'::"text", "p_client_id" "uuid" DEFAULT NULL::"uuid", "p_types_projet" "text"[] DEFAULT NULL::"text"[], "p_user_id" "uuid" DEFAULT NULL::"uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_user_id  uuid;
  v_profile  profiles%ROWTYPE;
  v_project  projects%ROWTYPE;
BEGIN
  v_user_id := COALESCE(auth.uid(), p_user_id);
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Utilisateur non identifié' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_profile FROM profiles WHERE id = v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable' USING ERRCODE = '42704';
  END IF;
  IF v_profile.role NOT IN ('admin', 'charge_prod') THEN
    RAISE EXCEPTION 'Permission refusée (rôle %)', v_profile.role USING ERRCODE = '42501';
  END IF;
  IF v_profile.org_id IS NULL THEN
    RAISE EXCEPTION 'Aucune organisation associée' USING ERRCODE = '23502';
  END IF;
  INSERT INTO projects (org_id, title, status, client_id, types_projet, created_by)
  VALUES (v_profile.org_id, p_title, COALESCE(p_status, 'prospect'),
          p_client_id, p_types_projet, v_user_id)
  RETURNING * INTO v_project;
  RETURN to_jsonb(v_project);
END;
$$;


ALTER FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text", "p_client_id" "uuid", "p_types_projet" "text"[], "p_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."current_user_role"() RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT role FROM profiles WHERE id = auth.uid()
$$;


ALTER FUNCTION "public"."current_user_role"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."devis_log_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_devis_id   uuid;
  v_entity     text;
  v_entity_id  uuid;
  v_label      text;
  v_changes    jsonb := '{}'::jsonb;
  v_actor      uuid := auth.uid();
  v_actor_name text;
begin
  select full_name into v_actor_name from profiles where id = v_actor;

  -- ── devis (métadonnées + ajustements globaux) ──────────────────────────────
  if tg_table_name = 'devis' then
    v_entity    := 'devis';
    v_devis_id  := coalesce(new.id, old.id);
    v_entity_id := v_devis_id;
    v_label     := coalesce(new.title, old.title);
    if tg_op = 'UPDATE' then
      if new.title is distinct from old.title then
        v_changes := v_changes || jsonb_build_object('title', jsonb_build_object('old', old.title, 'new', new.title)); end if;
      if new.status is distinct from old.status then
        v_changes := v_changes || jsonb_build_object('status', jsonb_build_object('old', old.status, 'new', new.status)); end if;
      if new.tva_rate is distinct from old.tva_rate then
        v_changes := v_changes || jsonb_build_object('tva_rate', jsonb_build_object('old', old.tva_rate, 'new', new.tva_rate)); end if;
      if new.acompte_pct is distinct from old.acompte_pct then
        v_changes := v_changes || jsonb_build_object('acompte_pct', jsonb_build_object('old', old.acompte_pct, 'new', new.acompte_pct)); end if;
      if new.marge_globale_pct is distinct from old.marge_globale_pct then
        v_changes := v_changes || jsonb_build_object('marge_globale_pct', jsonb_build_object('old', old.marge_globale_pct, 'new', new.marge_globale_pct)); end if;
      if new.assurance_pct is distinct from old.assurance_pct then
        v_changes := v_changes || jsonb_build_object('assurance_pct', jsonb_build_object('old', old.assurance_pct, 'new', new.assurance_pct)); end if;
      if new.remise_globale_pct is distinct from old.remise_globale_pct then
        v_changes := v_changes || jsonb_build_object('remise_globale_pct', jsonb_build_object('old', old.remise_globale_pct, 'new', new.remise_globale_pct)); end if;
      if new.remise_globale_montant is distinct from old.remise_globale_montant then
        v_changes := v_changes || jsonb_build_object('remise_globale_montant', jsonb_build_object('old', old.remise_globale_montant, 'new', new.remise_globale_montant)); end if;
      if new.notes is distinct from old.notes then
        v_changes := v_changes || jsonb_build_object('notes', jsonb_build_object('old', old.notes, 'new', new.notes)); end if;
      if v_changes = '{}'::jsonb then return null; end if;  -- bump updated_at seul → on ignore
    end if;

  -- ── catégories ─────────────────────────────────────────────────────────────
  elsif tg_table_name = 'devis_categories' then
    v_entity    := 'category';
    v_devis_id  := coalesce(new.devis_id, old.devis_id);
    v_entity_id := coalesce(new.id, old.id);
    v_label     := coalesce(new.name, old.name);
    if tg_op = 'UPDATE' then
      if new.name is distinct from old.name then
        v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('old', old.name, 'new', new.name)); end if;
      if new.dans_marge is distinct from old.dans_marge then
        v_changes := v_changes || jsonb_build_object('dans_marge', jsonb_build_object('old', old.dans_marge, 'new', new.dans_marge)); end if;
      if new.notes is distinct from old.notes then
        v_changes := v_changes || jsonb_build_object('notes', jsonb_build_object('old', old.notes, 'new', new.notes)); end if;
      if v_changes = '{}'::jsonb then return null; end if;  -- ex : reorder (sort_order) seul → ignoré
    end if;

  -- ── lignes ─────────────────────────────────────────────────────────────────
  elsif tg_table_name = 'devis_lines' then
    v_entity    := 'line';
    v_devis_id  := coalesce(new.devis_id, old.devis_id);
    v_entity_id := coalesce(new.id, old.id);
    v_label     := coalesce(new.produit, old.produit);
    if tg_op = 'UPDATE' then
      if new.produit is distinct from old.produit then
        v_changes := v_changes || jsonb_build_object('produit', jsonb_build_object('old', old.produit, 'new', new.produit)); end if;
      if new.description is distinct from old.description then
        v_changes := v_changes || jsonb_build_object('description', jsonb_build_object('old', old.description, 'new', new.description)); end if;
      if new.regime is distinct from old.regime then
        v_changes := v_changes || jsonb_build_object('regime', jsonb_build_object('old', old.regime, 'new', new.regime)); end if;
      if new.use_line is distinct from old.use_line then
        v_changes := v_changes || jsonb_build_object('use_line', jsonb_build_object('old', old.use_line, 'new', new.use_line)); end if;
      if new.nb is distinct from old.nb then
        v_changes := v_changes || jsonb_build_object('nb', jsonb_build_object('old', old.nb, 'new', new.nb)); end if;
      if new.quantite is distinct from old.quantite then
        v_changes := v_changes || jsonb_build_object('quantite', jsonb_build_object('old', old.quantite, 'new', new.quantite)); end if;
      if new.unite is distinct from old.unite then
        v_changes := v_changes || jsonb_build_object('unite', jsonb_build_object('old', old.unite, 'new', new.unite)); end if;
      if new.tarif_ht is distinct from old.tarif_ht then
        v_changes := v_changes || jsonb_build_object('tarif_ht', jsonb_build_object('old', old.tarif_ht, 'new', new.tarif_ht)); end if;
      if new.cout_ht is distinct from old.cout_ht then
        v_changes := v_changes || jsonb_build_object('cout_ht', jsonb_build_object('old', old.cout_ht, 'new', new.cout_ht)); end if;
      if new.remise_pct is distinct from old.remise_pct then
        v_changes := v_changes || jsonb_build_object('remise_pct', jsonb_build_object('old', old.remise_pct, 'new', new.remise_pct)); end if;
      if new.category_id is distinct from old.category_id then
        v_changes := v_changes || jsonb_build_object('category_id', jsonb_build_object('old', old.category_id, 'new', new.category_id)); end if;
      if v_changes = '{}'::jsonb then return null; end if;  -- ex : reorder (sort_order) seul → ignoré
    end if;

  else
    return null;
  end if;

  -- Suppression en cascade d'un devis entier : le devis parent n'existe plus,
  -- inutile (et impossible, FK) de journaliser ses lignes/catégories.
  if not exists (select 1 from devis where id = v_devis_id) then
    return null;
  end if;

  insert into devis_audit (devis_id, actor_id, actor_name, op, entity, entity_id, entity_label, changes)
  values (v_devis_id, v_actor, v_actor_name, tg_op, v_entity, v_entity_id, v_label, v_changes);

  return null;  -- AFTER trigger : valeur de retour ignorée
end $$;


ALTER FUNCTION "public"."devis_log_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."devis_stamp_status_dates"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
begin
  if new.status is distinct from old.status then
    if new.status = 'envoye' then
      new.sent_at := coalesce(new.sent_at, now());  -- premier envoi seulement
    elsif new.status = 'accepte' then
      new.accepted_at := now();
    elsif new.status = 'refuse' then
      new.refused_at := now();
    end if;
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."devis_stamp_status_dates"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM embauches e
    JOIN embauche_dossiers d ON d.id = e.dossier_id
    WHERE e.id = e_id
      AND d.org_id = get_user_org_id()
      AND (
        is_admin()
        OR (d.mode = 'frais_reels'
            AND d.project_id IS NOT NULL
            AND can_read_outil(d.project_id, 'embauches'))
      )
  );
$$;


ALTER FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") IS 'Garde-fou marge : admin partout, les autres uniquement en mode frais_reels.';



CREATE OR REPLACE FUNCTION "public"."embauche_dossier_editable"("d_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM embauche_dossiers d
    WHERE d.id = d_id
      AND d.org_id = get_user_org_id()
      AND (
        is_admin()
        OR (d.project_id IS NOT NULL
            AND can_edit_outil(d.project_id, 'embauches'))
      )
  );
$$;


ALTER FUNCTION "public"."embauche_dossier_editable"("d_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_dossier_readable"("d_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM embauche_dossiers d
    WHERE d.id = d_id
      AND d.org_id = get_user_org_id()
      AND (
        is_admin()
        OR (d.project_id IS NOT NULL
            AND can_read_outil(d.project_id, 'embauches'))
      )
  );
$$;


ALTER FUNCTION "public"."embauche_dossier_readable"("d_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  f RECORD;
  a text[] := COALESCE(p_champs, ARRAY[]::text[]);
BEGIN
  SELECT * INTO f
    FROM embauche_fiches
   WHERE id = p_fiche_id
     AND org_id = get_user_org_id()
     AND (is_admin() OR current_user_role() = 'charge_prod');

  IF f.id IS NULL THEN
    RAISE EXCEPTION 'fiche introuvable' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM contacts c
     WHERE c.id = p_contact_id AND c.org_id = f.org_id
  ) THEN
    RAISE EXCEPTION 'contact introuvable' USING ERRCODE = '42501';
  END IF;

  -- COALESCE partout : un champ retenu mais vide dans la fiche ne doit pas
  -- effacer ce qui est déjà connu.
  UPDATE contacts SET
    email          = CASE WHEN 'email'          = ANY(a) THEN COALESCE(f.email, email) ELSE email END,
    telephone      = CASE WHEN 'telephone'      = ANY(a) THEN COALESCE(f.telephone, telephone) ELSE telephone END,
    genre          = CASE WHEN 'genre'          = ANY(a) THEN COALESCE(f.genre, genre) ELSE genre END,
    date_naissance = CASE WHEN 'date_naissance' = ANY(a) THEN COALESCE(f.date_naissance, date_naissance) ELSE date_naissance END,
    lieu_naissance = CASE WHEN 'lieu_naissance' = ANY(a) THEN COALESCE(f.lieu_naissance, lieu_naissance) ELSE lieu_naissance END,
    numero_secu    = CASE WHEN 'numero_secu'    = ANY(a) THEN COALESCE(f.numero_secu, numero_secu) ELSE numero_secu END,
    numero_conges_spectacles = CASE WHEN 'numero_conges_spectacles' = ANY(a)
                                    THEN COALESCE(f.numero_conges_spectacles, numero_conges_spectacles)
                                    ELSE numero_conges_spectacles END,
    visite_medicale_le = CASE WHEN 'visite_medicale_le' = ANY(a) THEN COALESCE(f.visite_medicale_le, visite_medicale_le) ELSE visite_medicale_le END,
    impots_pays        = CASE WHEN 'impots_pays'        = ANY(a) THEN COALESCE(f.impots_pays, impots_pays) ELSE impots_pays END,
    abattement_forfaitaire = CASE WHEN 'abattement_forfaitaire' = ANY(a)
                                  THEN COALESCE(f.abattement_forfaitaire, abattement_forfaitaire)
                                  ELSE abattement_forfaitaire END,
    -- L'IBAN et le BIC vont ensemble : un IBAN neuf avec l'ancien BIC ferait
    -- un virement rejeté.
    iban = CASE WHEN 'iban' = ANY(a) THEN COALESCE(f.iban, iban) ELSE iban END,
    bic  = CASE WHEN 'iban' = ANY(a) AND f.iban IS NOT NULL THEN f.bic ELSE bic END,
    address     = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.adresse, address) ELSE address END,
    code_postal = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.code_postal, code_postal) ELSE code_postal END,
    ville       = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.ville, ville) ELSE ville END,
    pays        = CASE WHEN 'adresse' = ANY(a) THEN COALESCE(f.pays, pays) ELSE pays END
  WHERE id = p_contact_id;

  -- La ligne d'embauche suit : c'est elle que le tableur affiche.
  IF f.embauche_id IS NOT NULL THEN
    UPDATE embauches SET
      contact_id   = COALESCE(contact_id, p_contact_id),
      email        = COALESCE(f.email, email),
      telephone    = COALESCE(f.telephone, telephone),
      infos_recues = true,
      updated_at   = now()
    WHERE id = f.embauche_id;
  END IF;

  UPDATE embauche_fiches
     SET statut = 'appliquee',
         contact_id = p_contact_id,
         traite_le = now(),
         traite_par = auth.uid()
   WHERE id = p_fiche_id;

  RETURN jsonb_build_object('ok', true, 'contact_id', p_contact_id);
END;
$$;


ALTER FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  r        RECORD;
  v_result jsonb;
BEGIN
  SELECT * INTO r FROM _embauche_fiche_resolve(p_token);

  SELECT jsonb_build_object(
    'token_id', r.token_id,
    'personnel', r.embauche_id IS NOT NULL,
    'destinataire', CASE WHEN r.embauche_id IS NULL THEN NULL ELSE (
      SELECT NULLIF(btrim(COALESCE(e.prenom, '') || ' ' || COALESCE(e.nom, '')), '')
        FROM embauches e WHERE e.id = r.embauche_id
    ) END,
    'dossier', (
      SELECT jsonb_build_object('nom', d.nom, 'date_debut', d.date_debut, 'date_fin', d.date_fin)
        FROM embauche_dossiers d WHERE d.id = r.dossier_id
    ),
    'projet', (
      SELECT jsonb_build_object('nom', p.title)
        FROM embauche_dossiers d
        JOIN projects p ON p.id = d.project_id
       WHERE d.id = r.dossier_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'display_name', o.display_name,
        'legal_name', o.legal_name,
        'logo_url_clair', o.logo_url_clair,
        'logo_url_sombre', o.logo_url_sombre,
        'logo_banner_url', o.logo_banner_url,
        'brand_color', o.brand_color
      )
      FROM organisations o WHERE o.id = r.org_id
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  r      RECORD;
  v_nom  text;
  v_id   uuid;
BEGIN
  SELECT * INTO r FROM _embauche_fiche_resolve(p_token);

  v_nom := NULLIF(btrim(COALESCE(p_fiche->>'nom', '')), '');
  IF v_nom IS NULL THEN
    RAISE EXCEPTION 'le nom est obligatoire' USING ERRCODE = '22023';
  END IF;

  INSERT INTO embauche_fiches (
    org_id, dossier_id, token_id, embauche_id,
    nom, prenom, email, telephone,
    genre, date_naissance, lieu_naissance, numero_secu,
    numero_conges_spectacles, visite_medicale_le, impots_pays,
    abattement_forfaitaire,
    iban, bic,
    adresse, code_postal, ville, pays,
    pieces
  ) VALUES (
    r.org_id, r.dossier_id, r.token_id, r.embauche_id,
    v_nom,
    NULLIF(btrim(COALESCE(p_fiche->>'prenom', '')), ''),
    NULLIF(lower(btrim(COALESCE(p_fiche->>'email', ''))), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'telephone', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'genre', '')), ''),
    NULLIF(p_fiche->>'date_naissance', '')::date,
    NULLIF(btrim(COALESCE(p_fiche->>'lieu_naissance', '')), ''),
    NULLIF(upper(regexp_replace(COALESCE(p_fiche->>'numero_secu', ''), '\s', '', 'g')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'numero_conges_spectacles', '')), ''),
    NULLIF(p_fiche->>'visite_medicale_le', '')::date,
    CASE WHEN p_fiche->>'impots_pays' IN ('france', 'etranger')
         THEN p_fiche->>'impots_pays' END,
    CASE WHEN jsonb_typeof(p_fiche->'abattement_forfaitaire') = 'boolean'
         THEN (p_fiche->>'abattement_forfaitaire')::boolean END,
    NULLIF(upper(regexp_replace(COALESCE(p_fiche->>'iban', ''), '\s', '', 'g')), ''),
    NULLIF(upper(btrim(COALESCE(p_fiche->>'bic', ''))), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'adresse', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'code_postal', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'ville', '')), ''),
    NULLIF(btrim(COALESCE(p_fiche->>'pays', '')), ''),
    COALESCE(p_fiche->'pieces', '[]'::jsonb)
  )
  RETURNING id INTO v_id;

  UPDATE embauche_fiche_tokens
     SET usage_count = usage_count + 1,
         last_used_at = now()
   WHERE id = r.token_id;

  -- Un accusé, rien de plus : pas d'ID exploitable, pas d'état de l'annuaire.
  RETURN jsonb_build_object('ok', true);
END;
$$;


ALTER FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."embauche_seed_cout"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO embauche_couts (embauche_id)
  VALUES (NEW.id)
  ON CONFLICT (embauche_id) DO NOTHING;
  RETURN NEW;
END $$;


ALTER FUNCTION "public"."embauche_seed_cout"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_org_id"() RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT org_id FROM profiles WHERE id = auth.uid()
$$;


ALTER FUNCTION "public"."get_user_org_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."has_finance_role"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT current_user_role() IN ('admin','charge_prod')
$$;


ALTER FUNCTION "public"."has_finance_role"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT current_user_role() = 'admin'
$$;


ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_internal"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT current_user_role() IN ('admin','charge_prod','coordinateur')
$$;


ALTER FUNCTION "public"."is_internal"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_project_member"("pid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM project_access pa
    JOIN projects p ON p.id = pa.project_id
    WHERE pa.user_id = auth.uid()
      AND pa.project_id = pid
      AND p.org_id = get_user_org_id()  -- ⚠️ Garde-fou multi-tenant
  )
$$;


ALTER FUNCTION "public"."is_project_member"("pid" "uuid") OWNER TO "postgres";


COMMENT ON FUNCTION "public"."is_project_member"("pid" "uuid") IS 'MT-0.3 : TRUE si le user courant a une attache project_access sur ce projet ET que le projet appartient à son org. Garde-fou multi-tenant.';



CREATE OR REPLACE FUNCTION "public"."mark_invitation_accepted"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  caller_email text;
  updated      int;
BEGIN
  -- Récupère l'email de l'utilisateur courant (depuis la table auth.users
  -- plutôt que auth.jwt() qui peut être vide selon le contexte).
  SELECT lower(email) INTO caller_email
  FROM auth.users
  WHERE id = auth.uid();

  IF caller_email IS NULL THEN
    RAISE EXCEPTION 'Aucun utilisateur authentifié';
  END IF;

  UPDATE invitations_log
  SET    accepted_at = now()
  WHERE  lower(email) = caller_email
    AND  accepted_at IS NULL;

  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated;
END;
$$;


ALTER FUNCTION "public"."mark_invitation_accepted"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."mark_invitation_accepted"() IS 'Chantier 4C.2 : marque les invitations_log de l''appelant comme acceptées. Appelée depuis AcceptInvite après définition du mot de passe.';



CREATE OR REPLACE FUNCTION "public"."notify_devis_modified"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_devis record;
  v_recipient uuid;
  v_recipients uuid[];
  v_prefs record;
  v_existing record;
  v_count int;
  v_titre text;
  v_actor text;
  v_project_title text;
begin
  select id, project_id, sent_by, created_by, version_number, title
    into v_devis
    from devis where id = new.devis_id;
  if v_devis.id is null then return null; end if;

  v_recipients := array(
    select distinct u from unnest(array[v_devis.sent_by, v_devis.created_by]) as u
    where u is not null and u is distinct from new.actor_id
  );
  if coalesce(array_length(v_recipients, 1), 0) = 0 then return null; end if;

  v_titre := 'Devis V' || coalesce(v_devis.version_number, 1)
             || coalesce(' « ' || nullif(v_devis.title, '') || ' »', '')
             || ' modifié';
  v_actor := coalesce(new.actor_name, 'quelqu''un');
  select title into v_project_title from projects where id = v_devis.project_id;

  foreach v_recipient in array v_recipients loop
    select notif_devis, notif_prefs into v_prefs
      from user_settings where user_id = v_recipient;
    if found then
      if v_prefs.notif_devis = false then continue; end if;
      if coalesce((v_prefs.notif_prefs->>'devis_modifications')::boolean, true) = false then
        continue;
      end if;
      -- Sourdines ciblées : devis précis ou projet entier
      if exists (
        select 1
        from jsonb_array_elements(coalesce(v_prefs.notif_prefs->'mutes', '[]'::jsonb)) m
        where (m->>'type' = 'devis'   and m->>'id' = new.devis_id::text)
           or (m->>'type' = 'project' and m->>'id' = v_devis.project_id::text)
      ) then continue; end if;
    end if;

    select id, coalesce((data->>'count')::int, 1) as cnt into v_existing
      from notifications
      where user_id = v_recipient
        and type = 'devis_modifie'
        and lu = false
        and data->>'devis_id' = new.devis_id::text
        and created_at > now() - interval '24 hours'
      order by created_at desc
      limit 1;

    if v_existing.id is not null then
      v_count := v_existing.cnt + 1;
      update notifications
        set corps = v_count || ' modifications récentes, dernière par ' || v_actor || '.',
            data = jsonb_set(coalesce(data, '{}'::jsonb), '{count}', to_jsonb(v_count)),
            created_at = now()
        where id = v_existing.id;
    else
      insert into notifications (user_id, type, titre, corps, link_web, project_id, data)
      values (
        v_recipient,
        'devis_modifie',
        v_titre,
        '1 modification par ' || v_actor || '.',
        '/projets/' || v_devis.project_id || '/devis/' || v_devis.id,
        v_devis.project_id,
        jsonb_build_object('devis_id', v_devis.id, 'count', 1, 'project_title', v_project_title)
      );
    end if;
  end loop;

  return null;
end $$;


ALTER FUNCTION "public"."notify_devis_modified"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notify_musique_autor_rp"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_org           uuid;
  v_project_title text;
  v_track         text;
  v_media         text;
  v_actor         text;
  v_action        text;
  v_recipient     uuid;
  v_prefs         jsonb;
  v_existing      record;
  v_count         int;
BEGIN
  -- Actions internes : l'équipe les fait, pas besoin de se notifier.
  IF NEW.author_id IS NOT NULL THEN
    RETURN NULL;
  END IF;

  SELECT title, org_id INTO v_project_title, v_org
    FROM projects WHERE id = NEW.project_id;
  IF v_org IS NULL THEN RETURN NULL; END IF;

  -- Libellé track + média
  SELECT
    trim(BOTH ' ·' FROM
      COALESCE(NULLIF(pr.artiste_text, ''), ar.nom, '')
      || COALESCE(' · ' || NULLIF(pr.titre, ''), '')),
    li.nom
    INTO v_track, v_media
    FROM projet_musique_autorisations a
    JOIN projet_musique_livrable_link l ON l.id = a.link_id
    JOIN projet_musique_propositions pr ON pr.id = l.proposition_id
    LEFT JOIN projet_artistes ar ON ar.id = pr.artiste_id
    JOIN livrables li ON li.id = l.livrable_id
   WHERE a.id = NEW.autorisation_id;

  v_actor := COALESCE(NULLIF(NEW.author_name, ''), 'Un RP');
  IF NEW.kind = 'statut' THEN
    v_action := v_actor || ' : « ' ||
      CASE NEW.body
        WHEN 'a_lancer' THEN 'À lancer'
        WHEN 'envoyee'  THEN 'En cours'
        WHEN 'accordee' THEN 'Autorisé'
        WHEN 'refusee'  THEN 'Refusé'
        ELSE NEW.body
      END || ' » — ' || COALESCE(v_track, '') ||
      COALESCE(' (' || v_media || ')', '');
  ELSE
    v_action := v_actor || ' a commenté ' || COALESCE(v_track, '') ||
      COALESCE(' (' || v_media || ')', '');
  END IF;

  FOR v_recipient IN SELECT id FROM profiles WHERE org_id = v_org LOOP
    SELECT notif_prefs INTO v_prefs FROM user_settings WHERE user_id = v_recipient;
    IF v_prefs IS NOT NULL
       AND COALESCE((v_prefs->>'musiques_autorisations')::boolean, true) = false THEN
      CONTINUE;
    END IF;

    -- Condensation : une notif non lue < 24 h du même projet → incrément.
    SELECT id, COALESCE((data->>'count')::int, 1) AS cnt INTO v_existing
      FROM notifications
     WHERE user_id = v_recipient
       AND type = 'musique_autor'
       AND lu = false
       AND data->>'project_id' = NEW.project_id::text
       AND created_at > now() - interval '24 hours'
     ORDER BY created_at DESC
     LIMIT 1;

    IF v_existing.id IS NOT NULL THEN
      v_count := v_existing.cnt + 1;
      UPDATE notifications
         SET corps = v_count || ' mises à jour RP — dernière : ' || v_action,
             data = jsonb_set(COALESCE(data, '{}'::jsonb), '{count}', to_jsonb(v_count)),
             created_at = now()
       WHERE id = v_existing.id;
    ELSE
      INSERT INTO notifications (user_id, type, titre, corps, link_web, project_id, data)
      VALUES (
        v_recipient,
        'musique_autor',
        'Autorisations musiques',
        v_action,
        '/projets/' || NEW.project_id || '/musiques',
        NEW.project_id,
        jsonb_build_object(
          'project_id', NEW.project_id,
          'count', 1,
          'project_title', v_project_title
        )
      );
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;


ALTER FUNCTION "public"."notify_musique_autor_rp"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."planning_views_enforce_single_default"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.is_default = true THEN
    IF NEW.is_shared = true THEN
      UPDATE planning_views
        SET is_default = false
        WHERE org_id = NEW.org_id
          AND project_id IS NOT DISTINCT FROM NEW.project_id
          AND is_shared = true
          AND id <> NEW.id
          AND is_default = true;
    ELSE
      UPDATE planning_views
        SET is_default = false
        WHERE org_id = NEW.org_id
          AND project_id IS NOT DISTINCT FROM NEW.project_id
          AND is_shared = false
          AND created_by = NEW.created_by
          AND id <> NEW.id
          AND is_default = true;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."planning_views_enforce_single_default"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projects_guard_admin_cols"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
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

  -- Tout le reste (coordinateur, prestataire avec droit 'projet_info')
  -- édite l'identité / le planning / les specs, jamais l'administratif.
  NEW.org_id       := OLD.org_id;
  NEW.client_id    := OLD.client_id;
  NEW.status       := OLD.status;
  NEW.archived_at  := OLD.archived_at;
  NEW.ref_projet   := OLD.ref_projet;
  NEW.bon_commande := OLD.bon_commande;
  NEW.date_devis   := OLD.date_devis;
  NEW.note_prod    := OLD.note_prod;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projects_guard_admin_cols"() OWNER TO "postgres";


COMMENT ON FUNCTION "public"."projects_guard_admin_cols"() IS 'PROJ-INFO-EDIT : fige les colonnes administratives de projects pour les profils qui éditent la fiche via le droit outil projet_info (coordinateur, prestataire). Admin et charge_prod passent au travers.';



CREATE OR REPLACE FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.sort_order IS NULL OR NEW.sort_order = 0 THEN
    SELECT COALESCE(MAX(sort_order), 0) + 1
      INTO NEW.sort_order
      FROM projet_deroule_creneaux
     WHERE deroule_id = NEW.deroule_id;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  v_lane_deroule_id UUID;
BEGIN
  -- Skip check si pas de lane (mode multi_lane)
  IF NEW.lane_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT deroule_id INTO v_lane_deroule_id
    FROM projet_deroule_lanes
   WHERE id = NEW.lane_id;

  IF v_lane_deroule_id IS NULL THEN
    RAISE EXCEPTION 'Lane % introuvable', NEW.lane_id
      USING ERRCODE = '23503';
  END IF;

  IF v_lane_deroule_id != NEW.deroule_id THEN
    RAISE EXCEPTION 'La lane % appartient au déroulé %, pas à %',
      NEW.lane_id, v_lane_deroule_id, NEW.deroule_id
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_deroules_touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_deroules_touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_membres_sessions_touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_membres_sessions_touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_session_membres_check_same_project"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  member_project_id UUID;
BEGIN
  SELECT pm.project_id INTO member_project_id
  FROM projet_membres pm
  WHERE pm.id = NEW.membre_id;

  IF member_project_id IS NULL THEN
    RAISE EXCEPTION 'projet_session_membres : membre_id introuvable (%)', NEW.membre_id;
  END IF;

  IF NEW.project_id IS DISTINCT FROM member_project_id THEN
    RAISE EXCEPTION 'projet_session_membres : cross-project denied. Le membre appartient au projet % mais la session appartient au projet %.',
      member_project_id, NEW.project_id;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_session_membres_check_same_project"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_session_membres_set_project_id"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  SELECT s.project_id INTO NEW.project_id
  FROM projet_sessions s
  WHERE s.id = NEW.session_id;
  IF NEW.project_id IS NULL THEN
    RAISE EXCEPTION 'project_id introuvable pour session_id=%', NEW.session_id;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_session_membres_set_project_id"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_session_membres_touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_session_membres_touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_sessions_auto_sort_order"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  IF NEW.sort_order IS NULL OR NEW.sort_order = 0 THEN
    SELECT COALESCE(MAX(sort_order), 0) + 1
      INTO NEW.sort_order
      FROM projet_sessions
      WHERE project_id = NEW.project_id;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_sessions_auto_sort_order"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."projet_sessions_touch_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."projet_sessions_touch_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  SELECT project_id INTO v_project_id FROM matos_versions WHERE id = p_version_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'version introuvable' USING ERRCODE = '22023';
  END IF;

  -- can_edit_outil fait la vérif fine (membre org + droit outil 'materiel')
  IF NOT can_edit_outil(v_project_id, 'materiel') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE matos_versions
     SET closed_at          = NULL,
         closed_by          = NULL,
         closed_by_name     = NULL,
         bilan_archive_path = NULL
   WHERE id = p_version_id;

  RETURN jsonb_build_object('version_id', p_version_id, 'reopened', true);
END;
$$;


ALTER FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  SELECT project_id INTO v_project_id FROM matos_versions WHERE id = p_version_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'version introuvable' USING ERRCODE = '22023';
  END IF;

  IF NOT can_edit_outil(v_project_id, 'materiel') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE matos_versions
     SET rendu_closed_at         = NULL,
         rendu_closed_by         = NULL,
         rendu_closed_by_name    = NULL,
         bon_retour_archive_path = NULL
   WHERE id = p_version_id;

  RETURN jsonb_build_object('version_id', p_version_id, 'reopened', true);
END;
$$;


ALTER FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_deroule_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  UPDATE deroule_share_tokens
     SET revoked_at = COALESCE(revoked_at, now())
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_deroule_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_equipe_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  UPDATE equipe_share_tokens
     SET revoked_at = COALESCE(revoked_at, now())
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_equipe_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_ical_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  UPDATE ical_tokens
    SET revoked_at = COALESCE(revoked_at, now())
    WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_ical_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_livrable_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  UPDATE livrable_share_tokens
     SET revoked_at = COALESCE(revoked_at, now())
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_livrable_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_matos_check_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE matos_check_tokens
     SET revoked_at = COALESCE(revoked_at, now())
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_matos_check_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE matos_share_tokens
     SET revoked_at = now()
   WHERE id = p_token_id
     AND project_id IN (
       SELECT id FROM projects WHERE org_id = get_user_org_id()
     );
END;
$$;


ALTER FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE plans_share_tokens
     SET revoked_at = now()
   WHERE id = p_token_id
     AND project_id IN (
       SELECT id FROM projects WHERE org_id = get_user_org_id()
     );
END;
$$;


ALTER FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."revoke_project_share_token"("p_token_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  UPDATE project_share_tokens
     SET revoked_at = COALESCE(revoked_at, now())
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."revoke_project_share_token"("p_token_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."seed_default_planning_views_for_project"("p_project_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  -- Ne seed que si aucune vue n'existe déjà pour ce projet
  IF EXISTS (SELECT 1 FROM planning_views WHERE project_id = p_project_id) THEN
    RETURN;
  END IF;

  -- Vérifie d'abord que le projet existe (via INSERT ... SELECT ; 0 ligne
  -- si projet inconnu, pas d'erreur bruyante, comportement idempotent).
  INSERT INTO planning_views
    (org_id, project_id, name, kind, config, icon, sort_order, is_default, is_shared, created_by)
  SELECT
    p.org_id,
    p_project_id,
    seeds.name,
    seeds.kind,
    '{}'::jsonb,
    seeds.icon,
    seeds.sort_order,
    seeds.is_default,
    true,
    auth.uid()
  FROM projects p
  CROSS JOIN (
    VALUES
      ('Mois',    'calendar_month', 'Calendar',      10, true ),
      ('Semaine', 'calendar_week',  'CalendarDays',  20, false),
      ('Jour',    'calendar_day',   'CalendarClock', 30, false)
  ) AS seeds(name, kind, icon, sort_order, is_default)
  WHERE p.id = p_project_id;
END;
$$;


ALTER FUNCTION "public"."seed_default_planning_views_for_project"("p_project_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."seed_event_types_for_org"("p_org_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
BEGIN
  INSERT INTO event_types (org_id, slug, label, color, icon, category, default_all_day, sort_order, is_system)
  VALUES
    (p_org_id, 'pre_production', 'Pré-production',    '#A855F7', 'ClipboardList', 'pre_prod',  false, 10,  true),
    (p_org_id, 'reperages',      'Repérages',          '#8B5CF6', 'MapPin',        'pre_prod',  false, 20,  true),
    (p_org_id, 'casting',        'Casting',            '#7C3AED', 'Users',         'pre_prod',  false, 30,  true),
    (p_org_id, 'essais',         'Essais',             '#6D28D9', 'Sparkles',      'pre_prod',  false, 40,  true),
    (p_org_id, 'tournage',       'Tournage',           '#EF4444', 'Camera',        'tournage',  true,  50,  true),
    (p_org_id, 'montage',        'Montage',            '#3B82F6', 'Film',          'post_prod', false, 60,  true),
    (p_org_id, 'etalonnage',     'Étalonnage',         '#2563EB', 'Palette',       'post_prod', false, 70,  true),
    (p_org_id, 'mix_sound',      'Mix / sound design', '#1D4ED8', 'AudioWaveform', 'post_prod', false, 80,  true),
    (p_org_id, 'vfx_compo',      'VFX / compositing',  '#1E40AF', 'Wand2',         'post_prod', false, 90,  true),
    (p_org_id, 'livraison',      'Livraison',          '#10B981', 'PackageCheck',  'autre',     false, 100, true),
    (p_org_id, 'validation',     'Validation',         '#059669', 'CheckCircle2',  'autre',     false, 110, true),
    (p_org_id, 'reunion',        'Réunion',            '#6B7280', 'Users2',        'autre',     false, 120, true),
    (p_org_id, 'autre',          'Autre',              '#94A3B8', 'Circle',        'autre',     false, 130, true)
  ON CONFLICT (org_id, slug) DO NOTHING;
END;
$$;


ALTER FUNCTION "public"."seed_event_types_for_org"("p_org_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM contenus_share_tokens t
     WHERE t.id = p_token_id
       AND t.project_id IN (SELECT id FROM projects WHERE org_id = get_user_org_id())
  ) THEN
    RAISE EXCEPTION 'token introuvable' USING ERRCODE = '42501';
  END IF;

  UPDATE contenus_share_tokens
     SET password_hash = CASE
           WHEN p_password IS NULL OR length(p_password) = 0 THEN NULL
           ELSE crypt(p_password, gen_salt('bf'))
         END
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_can boolean;
BEGIN
  PERFORM 1
    FROM project_share_tokens t
   WHERE t.id = p_token_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'token not found' USING ERRCODE = '42704';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM project_share_tokens t
     WHERE t.id = p_token_id
       AND (
         is_admin()
         OR t.created_by = auth.uid()
         OR is_project_member(t.project_id)
       )
  ) INTO v_can;

  IF NOT v_can THEN
    RAISE EXCEPTION 'permission denied to modify this token'
      USING ERRCODE = '42501';
  END IF;

  UPDATE project_share_tokens
     SET password_hash = CASE
           WHEN p_password IS NULL OR length(trim(p_password)) = 0 THEN NULL
           ELSE crypt(p_password, gen_salt('bf'))
         END
   WHERE id = p_token_id;
END;
$$;


ALTER FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
  v_id         uuid;
BEGIN
  SELECT r.project_id INTO v_project_id
    FROM _contenus_share_resolve(p_token, p_password, true) r;

  IF p_kind NOT IN ('espace', 'photographe', 'suivi') THEN
    RAISE EXCEPTION 'liste inconnue' USING ERRCODE = '22023';
  END IF;
  IF p_valeur IS NULL OR length(trim(p_valeur)) = 0 THEN
    RETURN NULL;
  END IF;

  INSERT INTO projet_contenu_refs (project_id, kind, valeur)
  VALUES (v_project_id, p_kind, trim(p_valeur))
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id);
END;
$$;


ALTER FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
  v_id         uuid;
BEGIN
  SELECT r.project_id INTO v_project_id
    FROM _contenus_share_resolve(p_token, p_password, true) r;

  IF p_body IS NULL OR length(trim(p_body)) = 0 THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM projet_contenus
     WHERE id = p_contenu_id AND project_id = v_project_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'contenu introuvable' USING ERRCODE = '42501';
  END IF;

  INSERT INTO projet_contenu_events (project_id, contenu_id, kind, body, author_name)
  VALUES (v_project_id, p_contenu_id, 'comment', trim(p_body), p_author_name)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id);
END;
$$;


ALTER FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
  v_id         uuid;
BEGIN
  SELECT r.project_id INTO v_project_id
    FROM _contenus_share_resolve(p_token, p_password, true) r;

  -- Whitelist stricte : le portail ne choisit ni le projet, ni les
  -- horodatages, ni l'auteur enregistré.
  INSERT INTO projet_contenus (
    project_id, type, artiste_id, artiste_text, espace, date_contenu,
    photographe, drive_url, suivi_par, statut, created_by_name, updated_by_name
  ) VALUES (
    v_project_id,
    COALESCE(NULLIF(p_payload->>'type', ''), 'photo'),
    NULLIF(p_payload->>'artiste_id', '')::uuid,
    NULLIF(p_payload->>'artiste_text', ''),
    NULLIF(p_payload->>'espace', ''),
    NULLIF(p_payload->>'date_contenu', '')::date,
    NULLIF(p_payload->>'photographe', ''),
    NULLIF(p_payload->>'drive_url', ''),
    NULLIF(p_payload->>'suivi_par', ''),
    COALESCE(NULLIF(p_payload->>'statut', ''), 'en_attente'),
    p_author_name,
    p_author_name
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id);
END;
$$;


ALTER FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
BEGIN
  SELECT r.project_id INTO v_project_id
    FROM _contenus_share_resolve(p_token, p_password, true) r;

  UPDATE projet_contenus
     SET deleted_at = now()
   WHERE id = p_contenu_id AND project_id = v_project_id;
END;
$$;


ALTER FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
  v_can_edit   boolean;
  v_label      text;
  v_result     jsonb;
BEGIN
  SELECT r.project_id, r.can_edit, r.label
    INTO v_project_id, v_can_edit, v_label
    FROM _contenus_share_resolve(p_token, p_password, false) r;

  SELECT jsonb_build_object(
    'share', jsonb_build_object('label', v_label, 'can_edit', v_can_edit),
    'project', (
      SELECT jsonb_build_object(
        'id', p.id, 'title', p.title, 'ref_projet', p.ref_projet, 'cover_url', p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id', o.id, 'display_name', o.display_name, 'legal_name', o.legal_name,
        'tagline', o.tagline, 'logo_url_clair', o.logo_url_clair,
        'logo_url_sombre', o.logo_url_sombre, 'logo_banner_url', o.logo_banner_url,
        'brand_color', o.brand_color, 'website_url', o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    -- Même shape que listContenus côté desk : le front partage le tableau.
    'contenus', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id, 'project_id', c.project_id, 'type', c.type,
          'artiste_id', c.artiste_id, 'artiste_text', c.artiste_text,
          'espace', c.espace, 'date_contenu', c.date_contenu,
          'photographe', c.photographe, 'drive_url', c.drive_url,
          'suivi_par', c.suivi_par, 'statut', c.statut, 'decide_at', c.decide_at,
          'created_at', c.created_at, 'updated_at', c.updated_at,
          'created_by_name', c.created_by_name, 'updated_by_name', c.updated_by_name,
          'artiste', CASE WHEN a.id IS NULL THEN NULL ELSE
            jsonb_build_object('id', a.id, 'nom', a.nom, 'jour', a.jour) END
        ) ORDER BY c.date_contenu DESC NULLS LAST, c.created_at DESC
      )
      FROM projet_contenus c
      LEFT JOIN projet_artistes a ON a.id = c.artiste_id
      WHERE c.project_id = v_project_id AND c.deleted_at IS NULL
    ), '[]'::jsonb),
    'events', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', e.id, 'contenu_id', e.contenu_id, 'kind', e.kind,
          'body', e.body, 'author_name', e.author_name, 'created_at', e.created_at
        ) ORDER BY e.created_at
      )
      FROM projet_contenu_events e
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb),
    'refs', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('id', r.id, 'kind', r.kind, 'valeur', r.valeur)
        ORDER BY r.sort_order, r.valeur
      )
      FROM projet_contenu_refs r
      WHERE r.project_id = v_project_id
    ), '[]'::jsonb),
    -- Jours du projet : le portail étiquette « Jour 2 · vendredi 21 août »
    -- comme le desk, sans avoir accès aux déroulés.
    'jours', COALESCE((
      SELECT jsonb_agg(DISTINCT d.date_jour ORDER BY d.date_jour)
      FROM projet_deroules d
      WHERE d.project_id = v_project_id AND d.date_jour IS NOT NULL
    ), '[]'::jsonb),
    'artistes', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'nom', a.nom) ORDER BY a.nom)
      FROM projet_artistes a
      WHERE a.project_id = v_project_id
    ), '[]'::jsonb),
    'generated_at', now()
  ) INTO v_result;

  UPDATE contenus_share_tokens
     SET view_count = view_count + 1, last_accessed_at = now()
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id uuid;
  v_old_statut text;
  v_new_statut text;
BEGIN
  SELECT r.project_id INTO v_project_id
    FROM _contenus_share_resolve(p_token, p_password, true) r;

  SELECT statut INTO v_old_statut
    FROM projet_contenus
   WHERE id = p_contenu_id AND project_id = v_project_id AND deleted_at IS NULL;

  IF v_old_statut IS NULL THEN
    RAISE EXCEPTION 'contenu introuvable' USING ERRCODE = '42501';
  END IF;

  -- COALESCE sur la clé présente : un champ absent du patch n'est jamais
  -- écrasé, un champ présent à null est bien vidé.
  UPDATE projet_contenus SET
    type         = CASE WHEN p_patch ? 'type'         THEN COALESCE(NULLIF(p_patch->>'type', ''), type) ELSE type END,
    artiste_id   = CASE WHEN p_patch ? 'artiste_id'   THEN NULLIF(p_patch->>'artiste_id', '')::uuid ELSE artiste_id END,
    artiste_text = CASE WHEN p_patch ? 'artiste_text' THEN NULLIF(p_patch->>'artiste_text', '') ELSE artiste_text END,
    espace       = CASE WHEN p_patch ? 'espace'       THEN NULLIF(p_patch->>'espace', '') ELSE espace END,
    date_contenu = CASE WHEN p_patch ? 'date_contenu' THEN NULLIF(p_patch->>'date_contenu', '')::date ELSE date_contenu END,
    photographe  = CASE WHEN p_patch ? 'photographe'  THEN NULLIF(p_patch->>'photographe', '') ELSE photographe END,
    drive_url    = CASE WHEN p_patch ? 'drive_url'    THEN NULLIF(p_patch->>'drive_url', '') ELSE drive_url END,
    suivi_par    = CASE WHEN p_patch ? 'suivi_par'    THEN NULLIF(p_patch->>'suivi_par', '') ELSE suivi_par END,
    statut       = CASE WHEN p_patch ? 'statut'       THEN COALESCE(NULLIF(p_patch->>'statut', ''), statut) ELSE statut END,
    updated_by_name = COALESCE(p_author_name, updated_by_name)
  WHERE id = p_contenu_id AND project_id = v_project_id;

  SELECT statut INTO v_new_statut FROM projet_contenus WHERE id = p_contenu_id;

  IF v_new_statut IS DISTINCT FROM v_old_statut THEN
    INSERT INTO projet_contenu_events (project_id, contenu_id, kind, body, author_name)
    VALUES (v_project_id, p_contenu_id, 'statut', v_new_statut, p_author_name);
  END IF;
END;
$$;


ALTER FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_deroule_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_show_sensitive boolean;
  v_result         jsonb;
BEGIN
  SELECT project_id, show_sensitive
    INTO v_project_id, v_show_sensitive
    FROM _deroule_share_resolve(p_token);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',          (SELECT label FROM deroule_share_tokens WHERE token = p_token),
      'show_sensitive', v_show_sensitive
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',            p.id,
        'title',         p.title,
        'ref_projet',    p.ref_projet,
        'cover_url',     p.cover_url,
        -- Types V2 : pour permettre aux destinataires de voir les libellés
        -- et couleurs des types personnalisés (sinon gris fallback).
        'creneau_types', COALESCE(p.creneau_types, '[]'::jsonb)
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'deroules', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',               d.id,
          'date_jour',        d.date_jour,
          'titre',            d.titre,
          'granularite_min',  d.granularite_min,
          'display_step_min', d.display_step_min,
          'heure_debut_min',  d.heure_debut_min,
          'heure_fin_min',    d.heure_fin_min,
          'statut',           d.statut,
          'revision',         d.revision,
          'notes',            CASE WHEN v_show_sensitive THEN d.notes ELSE NULL END
        ) ORDER BY d.date_jour ASC, d.created_at ASC
      )
      FROM projet_deroules d
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'lanes', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         l.id,
          'deroule_id', l.deroule_id,
          'sort_order', l.sort_order,
          'libelle',    l.libelle,
          'type',       l.type,
          'membre_id',  l.membre_id,
          'couleur',    l.couleur
        ) ORDER BY l.deroule_id, l.sort_order
      )
      FROM projet_deroule_lanes l
      JOIN projet_deroules d ON d.id = l.deroule_id
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'creneaux', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                c.id,
          'deroule_id',        c.deroule_id,
          'lane_id',           c.lane_id,
          'multi_lane',        c.multi_lane,
          'lane_ids',          c.lane_ids,
          'heure_debut_min',   c.heure_debut_min,
          'heure_fin_min',     c.heure_fin_min,
          'titre',             c.titre,
          'description',       c.description,
          'type',              c.type,
          'couleur',           c.couleur,
          'lieu_text',         c.lieu_text,
          'statut',            c.statut,
          'sort_order',        c.sort_order,
          'alerte_text',       c.alerte_text,
          'alerte_niveau',     c.alerte_niveau,
          'source_creneau_id', c.source_creneau_id,
          'notes',             CASE WHEN v_show_sensitive THEN c.notes ELSE NULL END,
          'member_ids',        COALESCE((
            SELECT jsonb_agg(cm.membre_id ORDER BY cm.created_at)
              FROM projet_deroule_creneau_membres cm
             WHERE cm.creneau_id = c.id
          ), '[]'::jsonb)
        ) ORDER BY c.deroule_id, c.heure_debut_min, c.sort_order
      )
      FROM projet_deroule_creneaux c
      JOIN projet_deroules d ON d.id = c.deroule_id
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         m.id,
          'prenom',     COALESCE(c.prenom, m.prenom),
          'nom',        COALESCE(c.nom, m.nom),
          'specialite', m.specialite,
          'category',   m.category,
          'couleur',    m.couleur,
          'email',      CASE WHEN v_show_sensitive THEN COALESCE(c.email, m.email) ELSE NULL END,
          'telephone',  CASE WHEN v_show_sensitive THEN COALESCE(c.telephone, m.telephone) ELSE NULL END
        ) ORDER BY m.category NULLS FIRST, m.sort_order, m.created_at
      )
      FROM projet_membres m
      LEFT JOIN contacts c ON c.id = m.contact_id
      -- TOUS les membres du projet, sans filtre. L'ancien filtre « assignés
      -- à un créneau » (optimisation payload) a causé une famille de bugs :
      -- sélecteur Cadreur incomplet, liste d'export trouée, « Pour ? » sur
      -- le PNG — chaque surface qui résout un nom (lane perso, fiche
      -- fusionnée « +1 ») tombait sur un membre absent. Quelques rows de
      -- plus dans le payload valent mieux que ça.
      WHERE m.project_id = v_project_id
    ), '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_result;

  UPDATE deroule_share_tokens
     SET last_accessed_at = now(),
         view_count       = view_count + 1
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_deroule_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id         uuid;
  v_creneau_project_id uuid;
BEGIN
  -- 1. Valider le token (existant + non révoqué + non expiré).
  --    Lève une exception si invalide.
  SELECT project_id INTO v_project_id
    FROM _deroule_share_resolve(p_token);

  -- 2. Valider la valeur de statut côté serveur (defense in depth — le CHECK
  --    sur la table lèverait aussi, mais on veut une erreur claire).
  IF p_statut NOT IN ('planifie', 'en_cours', 'fait', 'annule') THEN
    RAISE EXCEPTION 'invalid statut: %', p_statut USING ERRCODE = '22023';
  END IF;

  -- 3. Vérifier que le créneau appartient bien au projet du token.
  SELECT d.project_id INTO v_creneau_project_id
    FROM projet_deroule_creneaux c
    JOIN projet_deroules d ON d.id = c.deroule_id
   WHERE c.id = p_creneau_id;

  IF v_creneau_project_id IS NULL THEN
    RAISE EXCEPTION 'creneau not found: %', p_creneau_id
      USING ERRCODE = 'P0002';
  END IF;
  IF v_creneau_project_id <> v_project_id THEN
    -- Cas malveillant : un token valide d'un autre projet essaie d'éditer
    -- un créneau qui ne lui appartient pas.
    RAISE EXCEPTION 'creneau does not belong to token project'
      USING ERRCODE = '28000';
  END IF;

  -- 4. UPDATE (trigger updated_at touche automatiquement updated_at).
  UPDATE projet_deroule_creneaux
     SET statut = p_statut
   WHERE id = p_creneau_id;

  -- 5. Stats du token (utilisé pour traçabilité accès).
  UPDATE deroule_share_tokens
     SET last_accessed_at = now()
   WHERE token = p_token;

  RETURN jsonb_build_object(
    'id',     p_creneau_id,
    'statut', p_statut
  );
END;
$$;


ALTER FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_equipe_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_scope          text;
  v_lot_id         uuid;
  v_show_sensitive boolean;
  v_result         jsonb;
BEGIN
  SELECT project_id, scope, lot_id, show_sensitive
    INTO v_project_id, v_scope, v_lot_id, v_show_sensitive
    FROM _equipe_share_resolve(p_token);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',          (SELECT label FROM equipe_share_tokens WHERE token = p_token),
      'scope',          v_scope,
      'lot_id',         v_lot_id,
      'show_sensitive', v_show_sensitive
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'category_order', (
      SELECT COALESCE(p.metadata->'equipe'->'category_order', '[]'::jsonb)
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'lots', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           l.id,
          'title',        l.title,
          'sort_order',   l.sort_order,
          'ref_devis_id', (
            SELECT d.id
              FROM devis d
             WHERE d.lot_id = l.id
             ORDER BY (d.status = 'accepte') DESC, d.version_number DESC
             LIMIT 1
          )
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM devis_lots l
      WHERE l.project_id = v_project_id
        AND l.archived = false
    ), '[]'::jsonb),
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                m.id,
          'category',          m.category,
          'sort_order',        m.sort_order,
          'specialite',        m.specialite,
          'regime',            m.regime,
          'movinmotion_statut',m.movinmotion_statut,
          'secteur',           m.secteur,
          'hebergement',       m.hebergement,
          'chauffeur',         m.chauffeur,
          'presence_days',     m.presence_days,
          'couleur',           m.couleur,
          'arrival_date',      m.arrival_date,
          'arrival_time',      m.arrival_time,
          'departure_date',    m.departure_date,
          'departure_time',    m.departure_time,
          'logistique_notes',  m.logistique_notes,
          -- NAME-PRIORITY-FIX : contact lié prioritaire (live), fallback
          -- sur m.prenom pour les hors-annuaire (contact_id NULL).
          'prenom', COALESCE(
            (SELECT c.prenom FROM contacts c WHERE c.id = m.contact_id),
            NULLIF(m.prenom, '')
          ),
          'nom', COALESCE(
            (SELECT c.nom FROM contacts c WHERE c.id = m.contact_id),
            NULLIF(m.nom, '')
          ),
          'email',             CASE WHEN v_show_sensitive THEN m.email ELSE NULL END,
          'telephone',         CASE WHEN v_show_sensitive THEN m.telephone ELSE NULL END,
          'devis_line_id',     m.devis_line_id,
          'devis_line', CASE
            WHEN m.devis_line_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',       dl.id,
                'devis_id', dl.devis_id,
                'produit',  dl.produit,
                'regime',   dl.regime
              )
              FROM devis_lines dl WHERE dl.id = m.devis_line_id
            )
            ELSE NULL
          END,
          'contact', CASE
            WHEN m.contact_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',                c.id,
                'prenom',            c.prenom,
                'nom',               c.nom,
                'specialite',        c.specialite,
                'regime_alimentaire',c.regime_alimentaire,
                'taille_tshirt',     c.taille_tshirt,
                'email',     CASE WHEN v_show_sensitive THEN c.email ELSE NULL END,
                'telephone', CASE WHEN v_show_sensitive THEN c.telephone ELSE NULL END,
                'ville',     CASE WHEN v_show_sensitive THEN c.ville     ELSE NULL END
              )
              FROM contacts c WHERE c.id = m.contact_id
            )
            ELSE NULL
          END
        ) ORDER BY
          (m.category IS NOT NULL) ASC,
          m.category NULLS FIRST,
          m.sort_order,
          m.created_at
      )
      FROM projet_membres m
      WHERE m.project_id = v_project_id
        AND m.parent_membre_id IS NULL
        AND (
          v_scope = 'all'
          OR (
            v_scope = 'lot'
            AND m.devis_line_id IS NOT NULL
            AND EXISTS (
              SELECT 1
                FROM devis_lines dl
                JOIN devis d ON d.id = dl.devis_id
               WHERE dl.id = m.devis_line_id
                 AND d.lot_id = v_lot_id
            )
          )
        )
    ), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                  psm.id,
          'membre_id',           psm.membre_id,
          'session_id',          psm.session_id,
          'sort_order',          ps.sort_order,
          'label',               ps.label,
          'lieu_principal_id',   ps.lieu_principal_id,
          'lieu_principal_text', ps.lieu_principal_text,
          'couleur',             ps.couleur,
          'start_date',          ps.start_date,
          'end_date',            ps.end_date,
          'notes',               ps.notes,
          'presence_days',       psm.presence_days,
          'arrival_date',        psm.arrival_date,
          'arrival_time',        CASE WHEN v_show_sensitive THEN psm.arrival_time   ELSE NULL END,
          'departure_date',      psm.departure_date,
          'departure_time',      CASE WHEN v_show_sensitive THEN psm.departure_time ELSE NULL END,
          'statut',              psm.statut
        )
        ORDER BY ps.sort_order, psm.membre_id
      )
      FROM projet_session_membres psm
      JOIN projet_sessions ps ON ps.id = psm.session_id
      WHERE psm.project_id = v_project_id
        AND EXISTS (
          SELECT 1 FROM projet_membres m
          WHERE m.id = psm.membre_id
            AND m.parent_membre_id IS NULL
            AND (
              v_scope = 'all'
              OR (
                v_scope = 'lot'
                AND m.devis_line_id IS NOT NULL
                AND EXISTS (
                  SELECT 1
                    FROM devis_lines dl
                    JOIN devis d ON d.id = dl.devis_id
                   WHERE dl.id = m.devis_line_id
                     AND d.lot_id = v_lot_id
                )
              )
            )
        )
    ), '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_result;

  UPDATE equipe_share_tokens
     SET last_accessed_at = now(),
         view_count       = view_count + 1
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_equipe_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_livrables_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id      uuid;
  v_config          jsonb;
  v_calendar_level  text;
  v_show_periodes   boolean;
  v_show_envoi      boolean;
  v_show_feedback   boolean;
  v_result          jsonb;
BEGIN
  -- Résout token → project_id + config (raise si invalide/expiré).
  SELECT project_id, config
    INTO v_project_id, v_config
    FROM _share_token_resolve(p_token);

  -- Lit les toggles avec fallback (config peut être incomplet si shape
  -- évolue dans le futur).
  v_calendar_level := COALESCE(v_config->>'calendar_level', 'hidden');
  v_show_periodes  := COALESCE((v_config->>'show_periodes')::boolean,    true);
  v_show_envoi     := COALESCE((v_config->>'show_envoi_prevu')::boolean, true);
  v_show_feedback  := COALESCE((v_config->>'show_feedback')::boolean,    true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',  (SELECT label  FROM livrable_share_tokens WHERE token = p_token),
      'config', v_config
    ),
    -- MT-PRE-1.A : org propriétaire du projet, branding-only (pas d'infos
    -- légales). NULL si l'org est introuvable ou si project.org_id est NULL
    -- (legacy — projets pré-multi-tenant). Le front fallback alors sur les
    -- valeurs Captiv historiques.
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'share_intro_text',  o.share_intro_text,
        'website_url',       o.website_url
      )
      FROM projects p
      JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url,
        -- Périodes uniquement si autorisé. On filtre les autres clés de
        -- metadata pour ne pas leaker des champs internes.
        'periodes', CASE
          WHEN v_show_periodes THEN COALESCE(p.metadata->'periodes', 'null'::jsonb)
          ELSE 'null'::jsonb
        END
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         b.id,
          'nom',        b.nom,
          'prefixe',    b.prefixe,
          'couleur',    b.couleur,
          'sort_order', b.sort_order
        ) ORDER BY b.sort_order, b.created_at
      )
      FROM livrable_blocks b
      WHERE b.project_id = v_project_id
        AND b.deleted_at IS NULL
    ), '[]'::jsonb),
    'livrables', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          -- Champs publics. Délibérément exclus :
          --   assignee_profile_id, assignee_external (qui fait quoi)
          --   notes (notes internes monteur)
          --   projet_dav (référence DaVinci Resolve)
          --   updated_by (qui a modifié quoi)
          --   devis_lot_id (lien commercial interne)
          'id',             l.id,
          'block_id',       l.block_id,
          'numero',         l.numero,
          'nom',            l.nom,
          'format',         l.format,
          'duree',          l.duree,
          'version_label',  l.version_label,
          'statut',         l.statut,
          'date_livraison', l.date_livraison,
          'lien_frame',     l.lien_frame,
          'lien_drive',     l.lien_drive,
          'sort_order',     l.sort_order
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM livrables l
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    'versions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                v.id,
          'livrable_id',       v.livrable_id,
          'numero_label',      v.numero_label,
          'date_envoi',        v.date_envoi,
          -- Date prévisionnelle : visible seulement si autorisé.
          'date_envoi_prevu',  CASE WHEN v_show_envoi THEN v.date_envoi_prevu ELSE NULL END,
          'lien_frame',        v.lien_frame,
          'statut_validation', v.statut_validation,
          -- Feedback client : visible seulement si autorisé.
          'feedback_client',   CASE WHEN v_show_feedback THEN v.feedback_client ELSE NULL END,
          'sort_order',        v.sort_order,
          'created_at',        v.created_at
        ) ORDER BY v.livrable_id, v.sort_order, v.created_at
      )
      FROM livrable_versions v
      JOIN livrables l ON l.id = v.livrable_id
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    -- Étapes uniquement si calendar_level='phases'. Ne contient que les
    -- champs nécessaires au rendu du mini-Gantt (kind, dates, event_type
    -- pour la couleur). Pas de notes, pas d'assignee.
    -- LIV-9 : event_type_id est porté DIRECTEMENT par livrable_etapes
    -- (pas par l'event miroir) — pas de jointure events nécessaire.
    'etapes', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',            e.id,
            'livrable_id',   e.livrable_id,
            'nom',           e.nom,
            'kind',          e.kind,
            'date_debut',    e.date_debut,
            'date_fin',      e.date_fin,
            'event_type_id', e.event_type_id,
            'sort_order',    e.sort_order
          ) ORDER BY e.date_debut, e.sort_order
        )
        FROM livrable_etapes e
        JOIN livrables l ON l.id = e.livrable_id
        WHERE l.project_id = v_project_id
          AND l.deleted_at IS NULL
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    -- Event types nécessaires aux couleurs des phases (uniquement si
    -- calendar_level='phases', sinon inutile).
    'event_types', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',       et.id,
            'slug',     et.slug,
            'label',    et.label,
            'color',    et.color,
            'category', et.category
          )
        )
        FROM event_types et
        WHERE et.id IN (
          SELECT DISTINCT le.event_type_id
            FROM livrable_etapes le
            JOIN livrables l ON l.id = le.livrable_id
           WHERE l.project_id = v_project_id
             AND l.deleted_at IS NULL
             AND le.event_type_id IS NOT NULL
        )
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'generated_at', now()
  )
  INTO v_result;

  -- Bump compteur de vues (best effort, on n'échoue pas l'appel si busy).
  UPDATE livrable_share_tokens
     SET last_accessed_at = now(),
         view_count       = view_count + 1
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_livrables_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_logistique_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_label      text;
  v_show_overview  boolean;
  v_show_synthese  boolean;
  v_show_personnes boolean;
  v_show_v1        boolean;
  v_result     jsonb;
BEGIN
  SELECT project_id, label, show_overview, show_synthese, show_personnes
    INTO v_project_id, v_label, v_show_overview, v_show_synthese, v_show_personnes
    FROM _logistique_share_resolve(p_token);

  -- Les blocs V1 alimentent la vue d'ensemble ET la synthèse.
  v_show_v1 := v_show_overview OR v_show_synthese;

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label', v_label
    ),
    'config', jsonb_build_object(
      'show_overview',  v_show_overview,
      'show_synthese',  v_show_synthese,
      'show_personnes', v_show_personnes
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    -- Ordre des catégories crew défini dans l'Équipe
    -- (projects.metadata->'equipe'->'category_order'). La page publique ne
    -- peut pas lire le localStorage de l'admin : sans cette clé, elle
    -- affichait les personnes dans l'ordre alphabétique des catégories.
    'category_order', (
      SELECT COALESCE(p.metadata->'equipe'->'category_order', '[]'::jsonb)
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'global', (
      SELECT jsonb_build_object(
        'id',          g.id,
        'project_id',  g.project_id,
        'text',        g.text,
        'created_at',  g.created_at,
        'updated_at',  g.updated_at
      )
      FROM projet_logistique_v0_global g
      WHERE g.project_id = v_project_id
      LIMIT 1
    ),
    'global_documents', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           d.id,
          'global_id',    d.global_id,
          'storage_path', d.storage_path,
          'filename',     d.filename,
          'mime_type',    d.mime_type,
          'size_bytes',   d.size_bytes,
          'created_at',   d.created_at
        ) ORDER BY d.created_at
      )
      FROM projet_logistique_v0_global_documents d
      JOIN projet_logistique_v0_global g ON g.id = d.global_id
      WHERE g.project_id = v_project_id
    ), '[]'::jsonb),
    'entries', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                e.id,
          'project_id',        e.project_id,
          'membre_id',         e.membre_id,
          'transport_text',    e.transport_text,
          'hebergement_text',  e.hebergement_text,
          'repas_text',        e.repas_text,
          'hidden_kinds',      to_jsonb(COALESCE(e.hidden_kinds, '{}'::text[])),
          'created_at',        e.created_at,
          'updated_at',        e.updated_at
        ) ORDER BY COALESCE(c.nom, m.nom, ''), COALESCE(c.prenom, m.prenom, ''), e.created_at
      )
      FROM projet_logistique_v0_entries e
      JOIN projet_membres m ON m.id = e.membre_id
      LEFT JOIN contacts c ON c.id = m.contact_id
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb) END,
    'documents', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           d.id,
          'entry_id',     d.entry_id,
          'kind',         d.kind,
          'storage_path', d.storage_path,
          'filename',     d.filename,
          'mime_type',    d.mime_type,
          'size_bytes',   d.size_bytes,
          'created_at',   d.created_at
        ) ORDER BY d.entry_id, d.kind, d.created_at
      )
      FROM projet_logistique_v0_documents d
      JOIN projet_logistique_v0_entries e ON e.id = d.entry_id
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb) END,
    -- Docs V1 (billets trajets, résas hébergements) — chips des fiches par
    -- personne : même gate que show_personnes.
    'logistique_docs', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           ld.id,
          'parent_type',  ld.parent_type,
          'parent_id',    ld.parent_id,
          'storage_path', ld.storage_path,
          'filename',     ld.filename,
          'label',        ld.label,
          'mime_type',    ld.mime_type,
          'size_bytes',   ld.size_bytes,
          'created_at',   ld.created_at
        ) ORDER BY ld.created_at
      )
      FROM projet_logistique_docs ld
      WHERE ld.project_id = v_project_id
    ), '[]'::jsonb) END,
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',               m.id,
          'contact_id',       m.contact_id,
          'parent_membre_id', m.parent_membre_id,
          'category',         m.category,
          'sort_order',       m.sort_order,
          'created_at',       m.created_at,
          'prenom',           COALESCE(c.prenom, m.prenom),
          'nom',              COALESCE(c.nom, m.nom),
          'specialite',       m.specialite,
          'produit',          dl.produit
        ) ORDER BY m.category NULLS FIRST, m.sort_order, m.created_at
      )
      FROM projet_membres m
      LEFT JOIN contacts c ON c.id = m.contact_id
      LEFT JOIN devis_lines dl ON dl.id = m.devis_line_id
      WHERE m.project_id = v_project_id
    ), '[]'::jsonb),
    'participations', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',             psm.id,
          'session_id',     psm.session_id,
          'membre_id',      psm.membre_id,
          'presence_days',  to_jsonb(COALESCE(psm.presence_days, '{}'::text[])),
          'arrival_date',   psm.arrival_date,
          'arrival_time',   psm.arrival_time,
          'departure_date', psm.departure_date,
          'departure_time', psm.departure_time,
          'label',          s.label,
          'couleur',        s.couleur,
          'sort_order',     s.sort_order,
          'start_date',     s.start_date,
          'end_date',       s.end_date
        )
      )
      FROM projet_session_membres psm
      JOIN projet_sessions s ON s.id = psm.session_id
      WHERE s.project_id = v_project_id
    ), '[]'::jsonb) END,
    'trajets', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          t.id,
          'membre_id',   t.membre_id,
          'sens',        t.sens,
          'date_trajet', t.date_trajet,
          'etapes',      t.etapes,
          'notes',       t.notes
        ) ORDER BY t.date_trajet, t.sort_order
      )
      FROM projet_logistique_trajets t
      WHERE t.project_id = v_project_id
    ), '[]'::jsonb) END,
    'repas', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'membre_id',  r.membre_id,
          'date_repas', r.date_repas,
          'service',    r.service,
          'statut',     r.statut
        )
      )
      FROM projet_logistique_repas r
      WHERE r.project_id = v_project_id
    ), '[]'::jsonb) END,
    'nuits', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'membre_id',      n.membre_id,
          'date_nuit',      n.date_nuit,
          'hebergement_id', n.hebergement_id
        )
      )
      FROM projet_logistique_nuits n
      WHERE n.project_id = v_project_id
    ), '[]'::jsonb) END,
    'hebergements', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',      h.id,
          'nom',     h.nom,
          'type',    h.type,
          'adresse', h.adresse,
          'notes',   h.notes
        ) ORDER BY h.sort_order
      )
      FROM projet_logistique_hebergements h
      WHERE h.project_id = v_project_id
    ), '[]'::jsonb) END,
    'hebergement_membres', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'hebergement_id', hm.hebergement_id,
          'membre_id',      hm.membre_id,
          'chambre',        hm.chambre,
          'pdj',            hm.pdj
        )
      )
      FROM projet_logistique_hebergement_membres hm
      WHERE hm.project_id = v_project_id
    ), '[]'::jsonb) END,
    'generated_at', now()
  ) INTO v_result;

  -- Bump compteur de vues (best effort).
  UPDATE logistique_share_tokens
     SET last_accessed_at = now(),
         view_count       = view_count + 1
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_logistique_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_matos_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_version_id    uuid;
  v_config        jsonb;
  v_label         text;
  v_show_loueurs  boolean;
  v_show_qte      boolean;
  v_show_remark   boolean;
  v_show_flags    boolean;
  v_show_check    boolean;
  v_result        jsonb;
BEGIN
  SELECT project_id, version_id_resolved, config, label
    INTO v_project_id, v_version_id, v_config, v_label
    FROM _matos_share_resolve(p_token);

  v_show_loueurs := COALESCE((v_config->>'show_loueurs')::boolean,    true);
  v_show_qte     := COALESCE((v_config->>'show_quantites')::boolean,  true);
  v_show_remark  := COALESCE((v_config->>'show_remarques')::boolean,  false);
  v_show_flags   := COALESCE((v_config->>'show_flags')::boolean,      false);
  v_show_check   := COALESCE((v_config->>'show_checklist')::boolean,  false);

  SELECT jsonb_build_object(
    'share', jsonb_build_object('label', v_label, 'config', v_config),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'version', (
      SELECT jsonb_build_object(
        'id',        v.id,
        'numero',    v.numero,
        'label',     v.label,
        'is_active', v.is_active,
        'mode',      CASE
          WHEN (SELECT t.version_id IS NULL FROM matos_share_tokens t WHERE t.token = p_token)
            THEN 'active'
          ELSE 'snapshot'
        END
      )
      FROM matos_versions v WHERE v.id = v_version_id
    ),
    'versions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',        v.id,
          'numero',    v.numero,
          'label',     v.label,
          'is_active', v.is_active
        ) ORDER BY v.numero, v.created_at
      )
      FROM matos_versions v
      WHERE v.project_id = v_project_id
    ), '[]'::jsonb),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          b.id,
          'titre',       b.titre,
          'description', b.description,
          'couleur',     b.couleur,
          'affichage',   b.affichage,
          'sort_order',  b.sort_order
        ) ORDER BY b.sort_order, b.created_at
      )
      FROM matos_blocks b
      WHERE b.version_id = v_version_id
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          i.id,
          'block_id',    i.block_id,
          'label',       i.label,
          'designation', i.designation,
          'quantite',    CASE WHEN v_show_qte    THEN i.quantite  ELSE NULL END,
          'flag',        CASE WHEN v_show_flags  THEN i.flag      ELSE NULL END,
          'remarques',   CASE WHEN v_show_remark THEN i.remarques ELSE NULL END,
          'pre_check_at',  CASE WHEN v_show_check THEN i.pre_check_at  ELSE NULL END,
          'post_check_at', CASE WHEN v_show_check THEN i.post_check_at ELSE NULL END,
          'prod_check_at', CASE WHEN v_show_check THEN i.prod_check_at ELSE NULL END,
          'sort_order',  i.sort_order,
          'loueurs', CASE
            WHEN v_show_loueurs THEN COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id',         f.id,
                  'nom',        f.nom,
                  'sort_order', mil.sort_order
                ) ORDER BY mil.sort_order, f.nom
              )
              FROM matos_item_loueurs mil
              LEFT JOIN fournisseurs f ON f.id = mil.loueur_id
              WHERE mil.item_id = i.id
            ), '[]'::jsonb)
            ELSE '[]'::jsonb
          END
        ) ORDER BY i.sort_order, i.created_at
      )
      FROM matos_items i
      JOIN matos_blocks b ON b.id = i.block_id
      WHERE b.version_id = v_version_id
    ), '[]'::jsonb),
    'photos', '[]'::jsonb,
    'stats', jsonb_build_object(
      'total_items',  (
        SELECT COUNT(*)
          FROM matos_items i
          JOIN matos_blocks b ON b.id = i.block_id
         WHERE b.version_id = v_version_id
      ),
      'total_blocks', (
        SELECT COUNT(*) FROM matos_blocks WHERE version_id = v_version_id
      )
    ),
    'generated_at', now()
  ) INTO v_result;

  BEGIN
    UPDATE matos_share_tokens
       SET last_accessed_at = now(),
           view_count       = view_count + 1
     WHERE token = p_token;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_matos_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_autor_id   uuid;
  v_event      jsonb;
BEGIN
  v_project_id := _musique_autor_share_resolve(p_token);
  IF p_body IS NULL OR length(trim(p_body)) = 0 THEN
    RAISE EXCEPTION 'body required';
  END IF;
  IF length(p_body) > 2000 THEN
    RAISE EXCEPTION 'body too long';
  END IF;

  PERFORM 1
    FROM projet_musique_livrable_link l
    JOIN livrables li ON li.id = l.livrable_id
   WHERE l.id = p_link_id AND li.project_id = v_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'link not in project' USING ERRCODE = '28000';
  END IF;

  INSERT INTO projet_musique_autorisations (project_id, link_id)
  VALUES (v_project_id, p_link_id)
  ON CONFLICT (link_id) DO NOTHING;
  SELECT id INTO v_autor_id FROM projet_musique_autorisations WHERE link_id = p_link_id;

  INSERT INTO projet_musique_autorisation_events
    (project_id, autorisation_id, kind, body, author_name)
  VALUES (v_project_id, v_autor_id, 'comment', trim(p_body), p_author_name)
  RETURNING to_jsonb(projet_musique_autorisation_events.*) INTO v_event;

  RETURN v_event;
END;
$$;


ALTER FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_result     jsonb;
BEGIN
  v_project_id := _musique_autor_share_resolve(p_token);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label', (SELECT label FROM musique_autor_share_tokens WHERE token = p_token)
    ),
    'project', (
      SELECT jsonb_build_object(
        'id', p.id, 'title', p.title, 'ref_projet', p.ref_projet, 'cover_url', p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id', o.id, 'display_name', o.display_name, 'legal_name', o.legal_name,
        'tagline', o.tagline, 'logo_url_clair', o.logo_url_clair,
        'logo_url_sombre', o.logo_url_sombre, 'logo_banner_url', o.logo_banner_url,
        'brand_color', o.brand_color, 'website_url', o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    -- Un objet par couple track × média — même shape que listAutorisationRows
    -- côté desk (le front partage le composant tableau).
    'links', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           l.id,
          'livrable_id',  l.livrable_id,
          'statut_local', l.statut_local,
          'livrable', jsonb_build_object(
            'id', li.id, 'nom', li.nom, 'sort_order', li.sort_order,
            'block', jsonb_build_object('id', b.id, 'sort_order', b.sort_order)
          ),
          'proposition', jsonb_build_object(
            'id', pr.id, 'titre', pr.titre, 'artiste_text', pr.artiste_text,
            'preview_url', pr.preview_url, 'lien_youtube', pr.lien_youtube,
            'duration_ms', pr.duration_ms,
            'artiste', CASE WHEN ar.id IS NULL THEN NULL ELSE
              jsonb_build_object('id', ar.id, 'nom', ar.nom, 'jour', ar.jour)
            END
          ),
          'autorisation', CASE WHEN a.id IS NULL THEN NULL ELSE
            jsonb_build_object(
              'id', a.id, 'statut', a.statut, 'envoyee_at', a.envoyee_at,
              'decidee_at', a.decidee_at, 'duree_utilisation', a.duree_utilisation,
              'suivi_par', a.suivi_par,
              'contact_label', a.contact_label, 'doc_signe', a.doc_signe,
              'master_url', a.master_url, 'utilise', a.utilise,
              'updated_at', a.updated_at, 'updated_by_name', a.updated_by_name
            )
          END
        )
      )
      FROM projet_musique_livrable_link l
      JOIN livrables li            ON li.id = l.livrable_id
      JOIN livrable_blocks b       ON b.id = li.block_id
      JOIN projet_musique_propositions pr ON pr.id = l.proposition_id
      LEFT JOIN projet_artistes ar ON ar.id = pr.artiste_id
      LEFT JOIN projet_musique_autorisations a ON a.link_id = l.id
      WHERE li.project_id = v_project_id
        AND li.deleted_at IS NULL
    ), '[]'::jsonb),
    -- Fil complet du projet (commentaires + journal). Auteur = full_name
    -- interne OU author_name saisi côté portail.
    'events', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', e.id, 'autorisation_id', e.autorisation_id, 'kind', e.kind,
          'body', e.body, 'created_at', e.created_at,
          'author_name', COALESCE(pf.full_name, e.author_name)
        ) ORDER BY e.created_at
      )
      FROM projet_musique_autorisation_events e
      LEFT JOIN profiles pf ON pf.id = e.author_id
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb),
    'generated_at', now()
  ) INTO v_result;

  UPDATE musique_autor_share_tokens
     SET last_accessed_at = now(), view_count = view_count + 1
   WHERE token = p_token;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_autor      projet_musique_autorisations%ROWTYPE;
  v_statut     text;
  v_result     jsonb;
BEGIN
  v_project_id := _musique_autor_share_resolve(p_token);

  -- Le link doit appartenir au projet du token.
  PERFORM 1
    FROM projet_musique_livrable_link l
    JOIN livrables li ON li.id = l.livrable_id
   WHERE l.id = p_link_id AND li.project_id = v_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'link not in project' USING ERRCODE = '28000';
  END IF;

  -- Get-or-create la row.
  INSERT INTO projet_musique_autorisations (project_id, link_id)
  VALUES (v_project_id, p_link_id)
  ON CONFLICT (link_id) DO NOTHING;
  SELECT * INTO v_autor FROM projet_musique_autorisations WHERE link_id = p_link_id;

  -- Whitelist stricte des champs éditables par les RP.
  IF p_patch ? 'statut' THEN
    v_statut := p_patch->>'statut';
    IF v_statut NOT IN ('a_lancer', 'envoyee', 'accordee', 'refusee') THEN
      RAISE EXCEPTION 'invalid statut';
    END IF;
    IF v_statut <> v_autor.statut THEN
      UPDATE projet_musique_autorisations SET
        statut     = v_statut,
        envoyee_at = CASE
          WHEN v_statut = 'envoyee' THEN COALESCE(envoyee_at, now())
          WHEN v_statut = 'a_lancer' THEN NULL
          ELSE envoyee_at END,
        decidee_at = CASE
          WHEN v_statut IN ('accordee', 'refusee') THEN now()
          WHEN v_statut = 'a_lancer' THEN NULL
          ELSE decidee_at END
      WHERE id = v_autor.id;
      INSERT INTO projet_musique_autorisation_events
        (project_id, autorisation_id, kind, body, author_name)
      VALUES (v_project_id, v_autor.id, 'statut', v_statut, p_author_name);
    END IF;
  END IF;

  UPDATE projet_musique_autorisations SET
    duree_utilisation = CASE WHEN p_patch ? 'duree_utilisation'
                             THEN NULLIF(p_patch->>'duree_utilisation', '')
                             ELSE duree_utilisation END,
    contact_label     = CASE WHEN p_patch ? 'contact_label'
                             THEN NULLIF(p_patch->>'contact_label', '')
                             ELSE contact_label END,
    suivi_par         = CASE WHEN p_patch ? 'suivi_par'
                             THEN NULLIF(p_patch->>'suivi_par', '')
                             ELSE suivi_par END,
    master_url        = CASE WHEN p_patch ? 'master_url'
                             THEN NULLIF(p_patch->>'master_url', '')
                             ELSE master_url END,
    doc_signe         = CASE WHEN p_patch ? 'doc_signe'
                             THEN COALESCE((p_patch->>'doc_signe')::boolean, false)
                             ELSE doc_signe END,
    utilise           = CASE WHEN p_patch ? 'utilise'
                             THEN COALESCE((p_patch->>'utilise')::boolean, false)
                             ELSE utilise END,
    updated_at        = now(),
    updated_by        = NULL,
    updated_by_name   = COALESCE(p_author_name, updated_by_name)
  WHERE id = v_autor.id;

  SELECT to_jsonb(a.*) INTO v_result
    FROM projet_musique_autorisations a
   WHERE a.id = v_autor.id;
  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_plans_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_scope          text;
  v_selected       uuid[];
  v_show_versions  boolean;
  v_label          text;
  v_result         jsonb;
BEGIN
  SELECT project_id, scope, selected_plan_ids, show_versions, label
    INTO v_project_id, v_scope, v_selected, v_show_versions, v_label
    FROM _plans_share_resolve(p_token);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',         v_label,
      'scope',         v_scope,
      'show_versions', v_show_versions
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'categories', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         c.id,
          'key',        c.key,
          'label',      c.label,
          'color',      c.color,
          'sort_order', c.sort_order
        ) ORDER BY c.sort_order, c.label
      )
      FROM plan_categories c
      JOIN projects p ON p.org_id = c.org_id
      WHERE p.id = v_project_id
        AND c.is_archived = false
    ), '[]'::jsonb),
    'plans', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                pl.id,
          'category_id',       pl.category_id,
          'name',              pl.name,
          'description',       pl.description,
          'tags',              pl.tags,
          'storage_path',      pl.storage_path,
          'thumbnail_path',    pl.thumbnail_path,
          'file_type',         pl.file_type,
          'file_size',         pl.file_size,
          'page_count',        pl.page_count,
          'applicable_dates',  pl.applicable_dates,
          'current_version',   pl.current_version,
          'sort_order',        pl.sort_order,
          'created_at',        pl.created_at,
          'versions', CASE
            WHEN v_show_versions THEN COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id',           pv.id,
                  'version_num',  pv.version_num,
                  'storage_path', pv.storage_path,
                  'file_type',    pv.file_type,
                  'file_size',    pv.file_size,
                  'page_count',   pv.page_count,
                  'comment',      pv.comment,
                  'created_at',   pv.created_at
                ) ORDER BY pv.version_num DESC
              )
              FROM plan_versions pv
              WHERE pv.plan_id = pl.id
            ), '[]'::jsonb)
            ELSE '[]'::jsonb
          END
        ) ORDER BY pl.sort_order, pl.created_at
      )
      FROM plans pl
      WHERE pl.project_id = v_project_id
        AND pl.is_archived = false
        AND (
          v_scope = 'all'
          OR (v_scope = 'selection' AND pl.id = ANY(v_selected))
        )
    ), '[]'::jsonb),
    'stats', jsonb_build_object(
      'total_plans', (
        SELECT COUNT(*)
          FROM plans pl
         WHERE pl.project_id = v_project_id
           AND pl.is_archived = false
           AND (
             v_scope = 'all'
             OR (v_scope = 'selection' AND pl.id = ANY(v_selected))
           )
      )
    ),
    'generated_at', now()
  ) INTO v_result;

  -- Bump compteur (best effort, on n'échoue jamais ici).
  BEGIN
    UPDATE plans_share_tokens
       SET last_accessed_at = now(),
           view_count       = view_count + 1
     WHERE token = p_token;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_plans_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_config         jsonb;
  v_show_sensitive boolean;
  v_result         jsonb;
BEGIN
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'deroule', p_password);

  v_show_sensitive := COALESCE((v_config->>'show_sensitive')::boolean, true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',          NULL,
      'show_sensitive', v_show_sensitive
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',            p.id,
        'title',         p.title,
        'ref_projet',    p.ref_projet,
        'cover_url',     p.cover_url,
        -- Idem que share_deroule_fetch.
        'creneau_types', COALESCE(p.creneau_types, '[]'::jsonb)
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'deroules', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',               d.id,
          'date_jour',        d.date_jour,
          'titre',            d.titre,
          'granularite_min',  d.granularite_min,
          'display_step_min', d.display_step_min,
          'heure_debut_min',  d.heure_debut_min,
          'heure_fin_min',    d.heure_fin_min,
          'statut',           d.statut,
          'revision',         d.revision,
          'notes',            CASE WHEN v_show_sensitive THEN d.notes ELSE NULL END
        ) ORDER BY d.date_jour ASC, d.created_at ASC
      )
      FROM projet_deroules d
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'lanes', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         l.id,
          'deroule_id', l.deroule_id,
          'sort_order', l.sort_order,
          'libelle',    l.libelle,
          'type',       l.type,
          'membre_id',  l.membre_id,
          'couleur',    l.couleur
        ) ORDER BY l.deroule_id, l.sort_order
      )
      FROM projet_deroule_lanes l
      JOIN projet_deroules d ON d.id = l.deroule_id
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'creneaux', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                c.id,
          'deroule_id',        c.deroule_id,
          'lane_id',           c.lane_id,
          'multi_lane',        c.multi_lane,
          'lane_ids',          c.lane_ids,
          'heure_debut_min',   c.heure_debut_min,
          'heure_fin_min',     c.heure_fin_min,
          'titre',             c.titre,
          'description',       c.description,
          'type',              c.type,
          'couleur',           c.couleur,
          'lieu_text',         c.lieu_text,
          'statut',            c.statut,
          'sort_order',        c.sort_order,
          'alerte_text',       c.alerte_text,
          'alerte_niveau',     c.alerte_niveau,
          'source_creneau_id', c.source_creneau_id,
          'notes',             CASE WHEN v_show_sensitive THEN c.notes ELSE NULL END,
          'member_ids',        COALESCE((
            SELECT jsonb_agg(cm.membre_id ORDER BY cm.created_at)
              FROM projet_deroule_creneau_membres cm
             WHERE cm.creneau_id = c.id
          ), '[]'::jsonb)
        ) ORDER BY c.deroule_id, c.heure_debut_min, c.sort_order
      )
      FROM projet_deroule_creneaux c
      JOIN projet_deroules d ON d.id = c.deroule_id
      WHERE d.project_id = v_project_id
    ), '[]'::jsonb),
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         m.id,
          'prenom',     COALESCE(c.prenom, m.prenom),
          'nom',        COALESCE(c.nom, m.nom),
          'specialite', m.specialite,
          'category',   m.category,
          'couleur',    m.couleur,
          'email',      CASE WHEN v_show_sensitive THEN COALESCE(c.email, m.email) ELSE NULL END,
          'telephone',  CASE WHEN v_show_sensitive THEN COALESCE(c.telephone, m.telephone) ELSE NULL END
        ) ORDER BY m.category NULLS FIRST, m.sort_order, m.created_at
      )
      FROM projet_membres m
      LEFT JOIN contacts c ON c.id = m.contact_id
      -- TOUS les membres du projet, sans filtre. L'ancien filtre « assignés
      -- à un créneau » (optimisation payload) a causé une famille de bugs :
      -- sélecteur Cadreur incomplet, liste d'export trouée, « Pour ? » sur
      -- le PNG — chaque surface qui résout un nom (lane perso, fiche
      -- fusionnée « +1 ») tombait sur un membre absent. Quelques rows de
      -- plus dans le payload valent mieux que ça.
      WHERE m.project_id = v_project_id
    ), '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_result;

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_config         jsonb;
  v_scope          text;
  v_lot_id         uuid;
  v_show_sensitive boolean;
  v_result         jsonb;
BEGIN
  -- Résout token + config équipe (raise si invalide ou page non activée).
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'equipe');

  v_scope          := COALESCE(v_config->>'scope', 'all');
  v_lot_id         := NULLIF(v_config->>'lot_id', '')::uuid;
  v_show_sensitive := COALESCE((v_config->>'show_sensitive')::boolean, true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',          NULL,  -- pas de label par sous-page (label porté par le token global)
      'scope',          v_scope,
      'lot_id',         v_lot_id,
      'show_sensitive', v_show_sensitive
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'category_order', (
      SELECT COALESCE(p.metadata->'equipe'->'category_order', '[]'::jsonb)
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'lots', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           l.id,
          'title',        l.title,
          'sort_order',   l.sort_order,
          'ref_devis_id', (
            SELECT d.id
              FROM devis d
             WHERE d.lot_id = l.id
             ORDER BY (d.status = 'accepte') DESC, d.version_number DESC
             LIMIT 1
          )
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM devis_lots l
      WHERE l.project_id = v_project_id
        AND l.archived = false
    ), '[]'::jsonb),
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                m.id,
          'category',          m.category,
          'sort_order',        m.sort_order,
          'specialite',        m.specialite,
          'regime',            m.regime,
          'movinmotion_statut',m.movinmotion_statut,
          'secteur',           m.secteur,
          'hebergement',       m.hebergement,
          'chauffeur',         m.chauffeur,
          'presence_days',     m.presence_days,
          'couleur',           m.couleur,
          'arrival_date',      m.arrival_date,
          'arrival_time',      m.arrival_time,
          'departure_date',    m.departure_date,
          'departure_time',    m.departure_time,
          'logistique_notes',  m.logistique_notes,
          'prenom',            m.prenom,
          'nom',               m.nom,
          'email',             CASE WHEN v_show_sensitive THEN m.email ELSE NULL END,
          'telephone',         CASE WHEN v_show_sensitive THEN m.telephone ELSE NULL END,
          'devis_line_id',     m.devis_line_id,
          'devis_line', CASE
            WHEN m.devis_line_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',       dl.id,
                'devis_id', dl.devis_id,
                'produit',  dl.produit,
                'regime',   dl.regime
              )
              FROM devis_lines dl WHERE dl.id = m.devis_line_id
            )
            ELSE NULL
          END,
          'contact', CASE
            WHEN m.contact_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',                c.id,
                'specialite',        c.specialite,
                'regime_alimentaire',c.regime_alimentaire,
                'taille_tshirt',     c.taille_tshirt,
                'email',     CASE WHEN v_show_sensitive THEN c.email ELSE NULL END,
                'telephone', CASE WHEN v_show_sensitive THEN c.telephone ELSE NULL END,
                'ville',     CASE WHEN v_show_sensitive THEN c.ville     ELSE NULL END
              )
              FROM contacts c WHERE c.id = m.contact_id
            )
            ELSE NULL
          END
        ) ORDER BY
          (m.category IS NOT NULL) ASC,
          m.category NULLS FIRST,
          m.sort_order,
          m.created_at
      )
      FROM projet_membres m
      WHERE m.project_id = v_project_id
        AND m.parent_membre_id IS NULL
        AND (
          v_scope = 'all'
          OR (
            v_scope = 'lot'
            AND m.devis_line_id IS NOT NULL
            AND EXISTS (
              SELECT 1
                FROM devis_lines dl
                JOIN devis d ON d.id = dl.devis_id
               WHERE dl.id = m.devis_line_id
                 AND d.lot_id = v_lot_id
            )
          )
        )
    ), '[]'::jsonb),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'equipe');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id     uuid;
  v_config         jsonb;
  v_scope          text;
  v_lot_id         uuid;
  v_show_sensitive boolean;
  v_result         jsonb;
BEGIN
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'equipe', p_password);

  v_scope          := COALESCE(v_config->>'scope', 'all');
  v_lot_id         := NULLIF(v_config->>'lot_id', '')::uuid;
  v_show_sensitive := COALESCE((v_config->>'show_sensitive')::boolean, true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',          NULL,
      'scope',          v_scope,
      'lot_id',         v_lot_id,
      'show_sensitive', v_show_sensitive
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'category_order', (
      SELECT COALESCE(p.metadata->'equipe'->'category_order', '[]'::jsonb)
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'lots', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           l.id,
          'title',        l.title,
          'sort_order',   l.sort_order,
          'ref_devis_id', (
            SELECT d.id
              FROM devis d
             WHERE d.lot_id = l.id
             ORDER BY (d.status = 'accepte') DESC, d.version_number DESC
             LIMIT 1
          )
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM devis_lots l
      WHERE l.project_id = v_project_id
        AND l.archived = false
    ), '[]'::jsonb),
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                m.id,
          'category',          m.category,
          'sort_order',        m.sort_order,
          'specialite',        m.specialite,
          'regime',            m.regime,
          'movinmotion_statut',m.movinmotion_statut,
          'secteur',           m.secteur,
          'hebergement',       m.hebergement,
          'chauffeur',         m.chauffeur,
          'presence_days',     m.presence_days,
          'couleur',           m.couleur,
          'arrival_date',      m.arrival_date,
          'arrival_time',      m.arrival_time,
          'departure_date',    m.departure_date,
          'departure_time',    m.departure_time,
          'logistique_notes',  m.logistique_notes,
          -- NAME-PRIORITY-FIX : contact lié prioritaire (live), fallback
          -- sur m.prenom pour les hors-annuaire (contact_id NULL).
          'prenom', COALESCE(
            (SELECT c.prenom FROM contacts c WHERE c.id = m.contact_id),
            NULLIF(m.prenom, '')
          ),
          'nom', COALESCE(
            (SELECT c.nom FROM contacts c WHERE c.id = m.contact_id),
            NULLIF(m.nom, '')
          ),
          'email',             CASE WHEN v_show_sensitive THEN m.email ELSE NULL END,
          'telephone',         CASE WHEN v_show_sensitive THEN m.telephone ELSE NULL END,
          'devis_line_id',     m.devis_line_id,
          'devis_line', CASE
            WHEN m.devis_line_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',       dl.id,
                'devis_id', dl.devis_id,
                'produit',  dl.produit,
                'regime',   dl.regime
              )
              FROM devis_lines dl WHERE dl.id = m.devis_line_id
            )
            ELSE NULL
          END,
          'contact', CASE
            WHEN m.contact_id IS NOT NULL THEN (
              SELECT jsonb_build_object(
                'id',                c.id,
                'specialite',        c.specialite,
                'regime_alimentaire',c.regime_alimentaire,
                'taille_tshirt',     c.taille_tshirt,
                'email',     CASE WHEN v_show_sensitive THEN c.email ELSE NULL END,
                'telephone', CASE WHEN v_show_sensitive THEN c.telephone ELSE NULL END,
                'ville',     CASE WHEN v_show_sensitive THEN c.ville     ELSE NULL END
              )
              FROM contacts c WHERE c.id = m.contact_id
            )
            ELSE NULL
          END
        ) ORDER BY
          (m.category IS NOT NULL) ASC,
          m.category NULLS FIRST,
          m.sort_order,
          m.created_at
      )
      FROM projet_membres m
      WHERE m.project_id = v_project_id
        AND m.parent_membre_id IS NULL
        AND (
          v_scope = 'all'
          OR (
            v_scope = 'lot'
            AND m.devis_line_id IS NOT NULL
            AND EXISTS (
              SELECT 1
                FROM devis_lines dl
                JOIN devis d ON d.id = dl.devis_id
               WHERE dl.id = m.devis_line_id
                 AND d.lot_id = v_lot_id
            )
          )
        )
    ), '[]'::jsonb),
    'sessions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                  psm.id,
          'membre_id',           psm.membre_id,
          'session_id',          psm.session_id,
          'sort_order',          ps.sort_order,
          'label',               ps.label,
          'lieu_principal_text', ps.lieu_principal_text,
          'couleur',             ps.couleur,
          'presence_days',       psm.presence_days,
          'arrival_date',        psm.arrival_date,
          'arrival_time',        CASE WHEN v_show_sensitive THEN psm.arrival_time   ELSE NULL END,
          'departure_date',      psm.departure_date,
          'departure_time',      CASE WHEN v_show_sensitive THEN psm.departure_time ELSE NULL END,
          'statut',              psm.statut
        )
        ORDER BY ps.sort_order, psm.membre_id
      )
      FROM projet_session_membres psm
      JOIN projet_sessions ps ON ps.id = psm.session_id
      WHERE psm.project_id = v_project_id
        AND EXISTS (
          SELECT 1 FROM projet_membres m
          WHERE m.id = psm.membre_id
            AND m.parent_membre_id IS NULL
            AND (
              v_scope = 'all'
              OR (
                v_scope = 'lot'
                AND m.devis_line_id IS NOT NULL
                AND EXISTS (
                  SELECT 1
                    FROM devis_lines dl
                    JOIN devis d ON d.id = dl.devis_id
                   WHERE dl.id = m.devis_line_id
                     AND d.lot_id = v_lot_id
                )
              )
            )
        )
    ), '[]'::jsonb),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'equipe');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_enabled    jsonb;
  v_label      text;
  v_result     jsonb;
BEGIN
  SELECT project_id, enabled_pages, label
    INTO v_project_id, v_enabled, v_label
    FROM _project_share_token_resolve(p_token, NULL);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label', v_label,
      'enabled_pages', v_enabled
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    -- Teasers : compteurs simples pour cartes du hub. Calculés uniquement
    -- pour les pages activées, sinon clé = null.
    'teasers', jsonb_build_object(
      'equipe', CASE
        WHEN v_enabled ? 'equipe' THEN (
          SELECT jsonb_build_object(
            'persons',      COUNT(DISTINCT COALESCE(m.contact_id::text, m.id::text)),
            'attributions', COUNT(*)
          )
          FROM projet_membres m
          WHERE m.project_id = v_project_id
            AND m.parent_membre_id IS NULL
        )
        ELSE NULL
      END,
      'livrables', CASE
        WHEN v_enabled ? 'livrables' THEN (
          SELECT jsonb_build_object(
            'count', COUNT(*)
          )
          FROM livrables l
          WHERE l.project_id = v_project_id
            AND l.deleted_at IS NULL
        )
        ELSE NULL
      END
    ),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, '_hub');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id        uuid;
  v_enabled           jsonb;
  v_label             text;
  v_password_protected boolean;
  v_hub_notice        text;
  v_active_version    uuid;
  v_result            jsonb;
BEGIN
  SELECT project_id, enabled_pages, label
    INTO v_project_id, v_enabled, v_label
    FROM _project_share_token_resolve(p_token, NULL, p_password);

  SELECT password_hash IS NOT NULL, hub_notice
    INTO v_password_protected, v_hub_notice
    FROM project_share_tokens
   WHERE token = p_token;

  -- Pour le teaser matériel : on prend la version active courante du projet
  -- (le hub n'est pas un snapshot — il s'aligne sur "ce qui existe maintenant").
  -- Si le token utilisera plus tard un snapshot pour la sous-page matériel,
  -- le teaser pourrait diverger. C'est OK : le teaser donne juste un ordre
  -- de grandeur (counts), pas une donnée stricte.
  -- Multi-listes : le teaser compte la version active de la liste principale.
  IF v_enabled ? 'materiel' THEN
    v_active_version := _matos_active_version(v_project_id, NULL);
  END IF;

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',              v_label,
      'enabled_pages',      v_enabled,
      'password_protected', COALESCE(v_password_protected, false),
      'hub_notice',         v_hub_notice
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'teasers', jsonb_build_object(
      'equipe', CASE
        WHEN v_enabled ? 'equipe' THEN (
          SELECT jsonb_build_object(
            'persons',      COUNT(DISTINCT COALESCE(m.contact_id::text, m.id::text)),
            'attributions', COUNT(*)
          )
          FROM projet_membres m
          WHERE m.project_id = v_project_id
            AND m.parent_membre_id IS NULL
        )
        ELSE NULL
      END,
      'livrables', CASE
        WHEN v_enabled ? 'livrables' THEN (
          SELECT jsonb_build_object(
            'count', COUNT(*)
          )
          FROM livrables l
          WHERE l.project_id = v_project_id
            AND l.deleted_at IS NULL
        )
        ELSE NULL
      END,
      'materiel', CASE
        WHEN v_enabled ? 'materiel' AND v_active_version IS NOT NULL THEN (
          SELECT jsonb_build_object(
            'items',  (
              SELECT COUNT(*)
                FROM matos_items i
                JOIN matos_blocks b ON b.id = i.block_id
               WHERE b.version_id = v_active_version
            ),
            'blocks', (
              SELECT COUNT(*) FROM matos_blocks WHERE version_id = v_active_version
            )
          )
        )
        ELSE NULL
      END,
      'deroule', CASE
        WHEN v_enabled ? 'deroule' THEN (
          SELECT jsonb_build_object(
            'jours',    COUNT(DISTINCT d.id),
            'creneaux', (
              SELECT COUNT(*)
                FROM projet_deroule_creneaux c
                JOIN projet_deroules d2 ON d2.id = c.deroule_id
               WHERE d2.project_id = v_project_id
            )
          )
          FROM projet_deroules d
          WHERE d.project_id = v_project_id
        )
        ELSE NULL
      END,
      'logistique_v0', CASE
        WHEN v_enabled ? 'logistique_v0' THEN (
          SELECT jsonb_build_object(
            'personnes', COUNT(DISTINCT e.id),
            'documents', (
              SELECT COUNT(*)
                FROM projet_logistique_v0_documents d
                JOIN projet_logistique_v0_entries e2 ON e2.id = d.entry_id
               WHERE e2.project_id = v_project_id
            )
          )
          FROM projet_logistique_v0_entries e
          WHERE e.project_id = v_project_id
        )
        ELSE NULL
      END

    ),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, '_hub');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id      uuid;
  v_config          jsonb;
  v_calendar_level  text;
  v_show_periodes   boolean;
  v_show_envoi      boolean;
  v_show_feedback   boolean;
  v_result          jsonb;
BEGIN
  -- Résout token → project_id + config livrables (raise si invalide / expiré
  -- ou page non activée).
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'livrables');

  v_calendar_level := COALESCE(v_config->>'calendar_level', 'hidden');
  v_show_periodes  := COALESCE((v_config->>'show_periodes')::boolean,    true);
  v_show_envoi     := COALESCE((v_config->>'show_envoi_prevu')::boolean, true);
  v_show_feedback  := COALESCE((v_config->>'show_feedback')::boolean,    true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',  NULL,  -- pas de label par sous-page (porté par le token global)
      'config', v_config
    ),
    -- Branding org — aligné sur MT-PRE-1.A (inclut share_intro_text). On garde
    -- LEFT JOIN pour rester gracieux sur les projets pré-multi-tenant
    -- (org_id IS NULL).
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'share_intro_text',  o.share_intro_text,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url,
        'periodes', CASE
          WHEN v_show_periodes THEN COALESCE(p.metadata->'periodes', 'null'::jsonb)
          ELSE 'null'::jsonb
        END
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         b.id,
          'nom',        b.nom,
          'prefixe',    b.prefixe,
          'couleur',    b.couleur,
          'sort_order', b.sort_order
        ) ORDER BY b.sort_order, b.created_at
      )
      FROM livrable_blocks b
      WHERE b.project_id = v_project_id
        AND b.deleted_at IS NULL
    ), '[]'::jsonb),
    'livrables', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',             l.id,
          'block_id',       l.block_id,
          'numero',         l.numero,
          'nom',            l.nom,
          'format',         l.format,
          'duree',          l.duree,
          'version_label',  l.version_label,
          'statut',         l.statut,
          'date_livraison', l.date_livraison,
          'lien_frame',     l.lien_frame,
          'lien_drive',     l.lien_drive,
          'sort_order',     l.sort_order
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM livrables l
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    'versions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                v.id,
          'livrable_id',       v.livrable_id,
          'numero_label',      v.numero_label,
          'date_envoi',        v.date_envoi,
          'date_envoi_prevu',  CASE WHEN v_show_envoi THEN v.date_envoi_prevu ELSE NULL END,
          'lien_frame',        v.lien_frame,
          'statut_validation', v.statut_validation,
          'feedback_client',   CASE WHEN v_show_feedback THEN v.feedback_client ELSE NULL END,
          'sort_order',        v.sort_order,
          'created_at',        v.created_at
        ) ORDER BY v.livrable_id, v.sort_order, v.created_at
      )
      FROM livrable_versions v
      JOIN livrables l ON l.id = v.livrable_id
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    -- LIV-9 : event_type_id est porté DIRECTEMENT par livrable_etapes (la
    -- couleur de la barre Gantt est définie par l'étape, pas par l'event
    -- miroir). Pas de JOIN events nécessaire.
    'etapes', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',            e.id,
            'livrable_id',   e.livrable_id,
            'nom',           e.nom,
            'kind',          e.kind,
            'date_debut',    e.date_debut,
            'date_fin',      e.date_fin,
            'event_type_id', e.event_type_id,
            'sort_order',    e.sort_order
          ) ORDER BY e.date_debut, e.sort_order
        )
        FROM livrable_etapes e
        JOIN livrables l ON l.id = e.livrable_id
        WHERE l.project_id = v_project_id
          AND l.deleted_at IS NULL
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'event_types', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',       et.id,
            'slug',     et.slug,
            'label',    et.label,
            'color',    et.color,
            'category', et.category
          )
        )
        FROM event_types et
        WHERE et.id IN (
          SELECT DISTINCT le.event_type_id
            FROM livrable_etapes le
            JOIN livrables l ON l.id = le.livrable_id
           WHERE l.project_id = v_project_id
             AND l.deleted_at IS NULL
             AND le.event_type_id IS NOT NULL
        )
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'livrables');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id      uuid;
  v_config          jsonb;
  v_calendar_level  text;
  v_show_periodes   boolean;
  v_show_envoi      boolean;
  v_show_feedback   boolean;
  v_result          jsonb;
BEGIN
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'livrables', p_password);

  v_calendar_level := COALESCE(v_config->>'calendar_level', 'hidden');
  v_show_periodes  := COALESCE((v_config->>'show_periodes')::boolean,    true);
  v_show_envoi     := COALESCE((v_config->>'show_envoi_prevu')::boolean, true);
  v_show_feedback  := COALESCE((v_config->>'show_feedback')::boolean,    true);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',  NULL,
      'config', v_config
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'share_intro_text',  o.share_intro_text,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url,
        'periodes', CASE
          WHEN v_show_periodes THEN COALESCE(p.metadata->'periodes', 'null'::jsonb)
          ELSE 'null'::jsonb
        END
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         b.id,
          'nom',        b.nom,
          'prefixe',    b.prefixe,
          'couleur',    b.couleur,
          'sort_order', b.sort_order
        ) ORDER BY b.sort_order, b.created_at
      )
      FROM livrable_blocks b
      WHERE b.project_id = v_project_id
        AND b.deleted_at IS NULL
    ), '[]'::jsonb),
    'livrables', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',             l.id,
          'block_id',       l.block_id,
          'numero',         l.numero,
          'nom',            l.nom,
          'format',         l.format,
          'duree',          l.duree,
          'version_label',  l.version_label,
          'statut',         l.statut,
          'date_livraison', l.date_livraison,
          'lien_frame',     l.lien_frame,
          'lien_drive',     l.lien_drive,
          'sort_order',     l.sort_order
        ) ORDER BY l.sort_order, l.created_at
      )
      FROM livrables l
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    'versions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                v.id,
          'livrable_id',       v.livrable_id,
          'numero_label',      v.numero_label,
          'date_envoi',        v.date_envoi,
          'date_envoi_prevu',  CASE WHEN v_show_envoi THEN v.date_envoi_prevu ELSE NULL END,
          'lien_frame',        v.lien_frame,
          'statut_validation', v.statut_validation,
          'feedback_client',   CASE WHEN v_show_feedback THEN v.feedback_client ELSE NULL END,
          'sort_order',        v.sort_order,
          'created_at',        v.created_at
        ) ORDER BY v.livrable_id, v.sort_order, v.created_at
      )
      FROM livrable_versions v
      JOIN livrables l ON l.id = v.livrable_id
      WHERE l.project_id = v_project_id
        AND l.deleted_at IS NULL
    ), '[]'::jsonb),
    'etapes', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',            e.id,
            'livrable_id',   e.livrable_id,
            'nom',           e.nom,
            'kind',          e.kind,
            'date_debut',    e.date_debut,
            'date_fin',      e.date_fin,
            'event_type_id', e.event_type_id,
            'sort_order',    e.sort_order
          ) ORDER BY e.date_debut, e.sort_order
        )
        FROM livrable_etapes e
        JOIN livrables l ON l.id = e.livrable_id
        WHERE l.project_id = v_project_id
          AND l.deleted_at IS NULL
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'event_types', CASE
      WHEN v_calendar_level = 'phases' THEN COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id',       et.id,
            'slug',     et.slug,
            'label',    et.label,
            'color',    et.color,
            'category', et.category
          )
        )
        FROM event_types et
        WHERE et.id IN (
          SELECT DISTINCT le.event_type_id
            FROM livrable_etapes le
            JOIN livrables l ON l.id = le.livrable_id
           WHERE l.project_id = v_project_id
             AND l.deleted_at IS NULL
             AND le.event_type_id IS NOT NULL
        )
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'livrables');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_project_id uuid;
  v_label      text;
  v_config     jsonb;
  v_show_overview  boolean;
  v_show_synthese  boolean;
  v_show_personnes boolean;
  v_show_v1        boolean;
  v_result     jsonb;
BEGIN
  SELECT project_id, label, page_config
    INTO v_project_id, v_label, v_config
    FROM _project_share_token_resolve(p_token, 'logistique_v0', p_password);

  v_show_overview  := COALESCE((v_config->>'show_overview')::boolean, true);
  v_show_synthese  := COALESCE((v_config->>'show_synthese')::boolean, true);
  v_show_personnes := COALESCE((v_config->>'show_personnes')::boolean, true);
  -- Les blocs V1 alimentent la vue d'ensemble ET la synthèse.
  v_show_v1 := v_show_overview OR v_show_synthese;

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label', v_label
    ),
    'config', jsonb_build_object(
      'show_overview',  v_show_overview,
      'show_synthese',  v_show_synthese,
      'show_personnes', v_show_personnes
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    -- Ordre des catégories crew défini dans l'Équipe
    -- (projects.metadata->'equipe'->'category_order'). La page publique ne
    -- peut pas lire le localStorage de l'admin : sans cette clé, elle
    -- affichait les personnes dans l'ordre alphabétique des catégories.
    'category_order', (
      SELECT COALESCE(p.metadata->'equipe'->'category_order', '[]'::jsonb)
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'global', (
      SELECT jsonb_build_object(
        'id',          g.id,
        'project_id',  g.project_id,
        'text',        g.text,
        'created_at',  g.created_at,
        'updated_at',  g.updated_at
      )
      FROM projet_logistique_v0_global g
      WHERE g.project_id = v_project_id
      LIMIT 1
    ),
    'global_documents', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           d.id,
          'global_id',    d.global_id,
          'storage_path', d.storage_path,
          'filename',     d.filename,
          'mime_type',    d.mime_type,
          'size_bytes',   d.size_bytes,
          'created_at',   d.created_at
        ) ORDER BY d.created_at
      )
      FROM projet_logistique_v0_global_documents d
      JOIN projet_logistique_v0_global g ON g.id = d.global_id
      WHERE g.project_id = v_project_id
    ), '[]'::jsonb),
    'entries', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                e.id,
          'project_id',        e.project_id,
          'membre_id',         e.membre_id,
          'transport_text',    e.transport_text,
          'hebergement_text',  e.hebergement_text,
          'repas_text',        e.repas_text,
          'hidden_kinds',      to_jsonb(COALESCE(e.hidden_kinds, '{}'::text[])),
          'created_at',        e.created_at,
          'updated_at',        e.updated_at
        ) ORDER BY COALESCE(c.nom, m.nom, ''), COALESCE(c.prenom, m.prenom, ''), e.created_at
      )
      FROM projet_logistique_v0_entries e
      JOIN projet_membres m ON m.id = e.membre_id
      LEFT JOIN contacts c ON c.id = m.contact_id
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb) END,
    'documents', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           d.id,
          'entry_id',     d.entry_id,
          'kind',         d.kind,
          'storage_path', d.storage_path,
          'filename',     d.filename,
          'mime_type',    d.mime_type,
          'size_bytes',   d.size_bytes,
          'created_at',   d.created_at
        ) ORDER BY d.entry_id, d.kind, d.created_at
      )
      FROM projet_logistique_v0_documents d
      JOIN projet_logistique_v0_entries e ON e.id = d.entry_id
      WHERE e.project_id = v_project_id
    ), '[]'::jsonb) END,
    -- V1 : TOUS les membres (grille + synthèse) — champs de fusion/tri pour
    -- listTechlistRows côté client. Pas d'email/téléphone.
    -- Docs V1 (billets trajets, résas hébergements) — chips des fiches par
    -- personne : même gate que show_personnes.
    'logistique_docs', CASE WHEN NOT v_show_personnes THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',           ld.id,
          'parent_type',  ld.parent_type,
          'parent_id',    ld.parent_id,
          'storage_path', ld.storage_path,
          'filename',     ld.filename,
          'label',        ld.label,
          'mime_type',    ld.mime_type,
          'size_bytes',   ld.size_bytes,
          'created_at',   ld.created_at
        ) ORDER BY ld.created_at
      )
      FROM projet_logistique_docs ld
      WHERE ld.project_id = v_project_id
    ), '[]'::jsonb) END,
    'membres', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',               m.id,
          'contact_id',       m.contact_id,
          'parent_membre_id', m.parent_membre_id,
          'category',         m.category,
          'sort_order',       m.sort_order,
          'created_at',       m.created_at,
          'prenom',           COALESCE(c.prenom, m.prenom),
          'nom',              COALESCE(c.nom, m.nom),
          'specialite',       m.specialite,
          'produit',          dl.produit
        ) ORDER BY m.category NULLS FIRST, m.sort_order, m.created_at
      )
      FROM projet_membres m
      LEFT JOIN contacts c ON c.id = m.contact_id
      LEFT JOIN devis_lines dl ON dl.id = m.devis_line_id
      WHERE m.project_id = v_project_id
    ), '[]'::jsonb),
    -- V1 : participations sessions Équipe (présences + arrivées/départs).
    'participations', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',             psm.id,
          'session_id',     psm.session_id,
          'membre_id',      psm.membre_id,
          'presence_days',  to_jsonb(COALESCE(psm.presence_days, '{}'::text[])),
          'arrival_date',   psm.arrival_date,
          'arrival_time',   psm.arrival_time,
          'departure_date', psm.departure_date,
          'departure_time', psm.departure_time,
          'label',          s.label,
          'couleur',        s.couleur,
          'sort_order',     s.sort_order,
          'start_date',     s.start_date,
          'end_date',       s.end_date
        )
      )
      FROM projet_session_membres psm
      JOIN projet_sessions s ON s.id = psm.session_id
      WHERE s.project_id = v_project_id
    ), '[]'::jsonb) END,
    -- V1 : trajets SANS coût (interne).
    'trajets', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          t.id,
          'membre_id',   t.membre_id,
          'sens',        t.sens,
          'date_trajet', t.date_trajet,
          'etapes',      t.etapes,
          'notes',       t.notes
        ) ORDER BY t.date_trajet, t.sort_order
      )
      FROM projet_logistique_trajets t
      WHERE t.project_id = v_project_id
    ), '[]'::jsonb) END,
    'repas', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'membre_id',  r.membre_id,
          'date_repas', r.date_repas,
          'service',    r.service,
          'statut',     r.statut
        )
      )
      FROM projet_logistique_repas r
      WHERE r.project_id = v_project_id
    ), '[]'::jsonb) END,
    'nuits', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'membre_id',      n.membre_id,
          'date_nuit',      n.date_nuit,
          'hebergement_id', n.hebergement_id
        )
      )
      FROM projet_logistique_nuits n
      WHERE n.project_id = v_project_id
    ), '[]'::jsonb) END,
    'hebergements', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',      h.id,
          'nom',     h.nom,
          'type',    h.type,
          'adresse', h.adresse,
          'notes',   h.notes
        ) ORDER BY h.sort_order
      )
      FROM projet_logistique_hebergements h
      WHERE h.project_id = v_project_id
    ), '[]'::jsonb) END,
    'hebergement_membres', CASE WHEN NOT v_show_v1 THEN '[]'::jsonb ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'hebergement_id', hm.hebergement_id,
          'membre_id',      hm.membre_id,
          'chambre',        hm.chambre,
          'pdj',            hm.pdj
        )
      )
      FROM projet_logistique_hebergement_membres hm
      WHERE hm.project_id = v_project_id
    ), '[]'::jsonb) END,
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'logistique_v0');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id    uuid;
  v_config        jsonb;
  v_version_id    uuid;
  v_show_loueurs  boolean;
  v_show_qte      boolean;
  v_show_remark   boolean;
  v_show_flags    boolean;
  v_show_check    boolean;
  v_result        jsonb;
BEGIN
  -- Résolution token + check mdp + check page activée.
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'materiel', p_password);

  -- Mode version : NULL = active courante, sinon snapshot figé.
  v_version_id := NULLIF(v_config->>'version_id', '')::uuid;
  -- Multi-listes : le mode 'active' suit la version active de la liste
  -- PRINCIPALE du projet (helper _matos_active_version).
  IF v_version_id IS NULL THEN
    v_version_id := _matos_active_version(v_project_id, NULL);
  END IF;

  -- Lecture des toggles avec fallback (cohérent DEFAULT_SHARE_CONFIG).
  v_show_loueurs := COALESCE((v_config->>'show_loueurs')::boolean,    true);
  v_show_qte     := COALESCE((v_config->>'show_quantites')::boolean,  true);
  v_show_remark  := COALESCE((v_config->>'show_remarques')::boolean,  false);
  v_show_flags   := COALESCE((v_config->>'show_flags')::boolean,      false);
  v_show_check   := COALESCE((v_config->>'show_checklist')::boolean,  false);

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',  NULL,  -- pas de label par sous-page (porté par token global)
      'config', v_config
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'version', (
      SELECT jsonb_build_object(
        'id',        v.id,
        'numero',    v.numero,
        'label',     v.label,
        'is_active', v.is_active,
        'mode',      CASE
          WHEN NULLIF(v_config->>'version_id', '') IS NULL
            THEN 'active'
          ELSE 'snapshot'
        END
      )
      FROM matos_versions v WHERE v.id = v_version_id
    ),
    'versions', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',        v.id,
          'numero',    v.numero,
          'label',     v.label,
          'is_active', v.is_active
        ) ORDER BY v.numero, v.created_at
      )
      FROM matos_versions v
      WHERE v.matos_liste_id = (
        SELECT mv.matos_liste_id FROM matos_versions mv WHERE mv.id = v_version_id
      )
    ), '[]'::jsonb),
    'blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         b.id,
          'titre',      b.titre,
          'couleur',    b.couleur,
          'affichage',  b.affichage,
          'sort_order', b.sort_order
        ) ORDER BY b.sort_order, b.created_at
      )
      FROM matos_blocks b
      WHERE b.version_id = v_version_id
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          i.id,
          'block_id',    i.block_id,
          'label',       i.label,
          'designation', i.designation,
          'quantite',    CASE WHEN v_show_qte    THEN i.quantite  ELSE NULL END,
          'flag',        CASE WHEN v_show_flags  THEN i.flag      ELSE NULL END,
          'remarques',   CASE WHEN v_show_remark THEN i.remarques ELSE NULL END,
          'pre_check_at',  CASE WHEN v_show_check THEN i.pre_check_at  ELSE NULL END,
          'post_check_at', CASE WHEN v_show_check THEN i.post_check_at ELSE NULL END,
          'prod_check_at', CASE WHEN v_show_check THEN i.prod_check_at ELSE NULL END,
          'sort_order',  i.sort_order,
          -- Loueurs : numero_reference JAMAIS exposé.
          'loueurs', CASE
            WHEN v_show_loueurs THEN COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id',         f.id,
                  'nom',        f.nom,
                  'sort_order', mil.sort_order
                ) ORDER BY mil.sort_order, f.nom
              )
              FROM matos_item_loueurs mil
              LEFT JOIN fournisseurs f ON f.id = mil.loueur_id
              WHERE mil.item_id = i.id
            ), '[]'::jsonb)
            ELSE '[]'::jsonb
          END
        ) ORDER BY i.sort_order, i.created_at
      )
      FROM matos_items i
      JOIN matos_blocks b ON b.id = i.block_id
      WHERE b.version_id = v_version_id
    ), '[]'::jsonb),
    -- Photos : pas implémenté en V1 (signed URLs storage à traiter en V2).
    'photos', '[]'::jsonb,
    'stats', jsonb_build_object(
      'total_items',  (
        SELECT COUNT(*)
          FROM matos_items i
          JOIN matos_blocks b ON b.id = i.block_id
         WHERE b.version_id = v_version_id
      ),
      'total_blocks', (
        SELECT COUNT(*) FROM matos_blocks WHERE version_id = v_version_id
      )
    ),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'materiel');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions'
    AS $$
DECLARE
  v_project_id    uuid;
  v_config        jsonb;
  v_scope         text;
  v_selected      uuid[];
  v_show_versions boolean;
  v_result        jsonb;
BEGIN
  -- Résolution token + check mdp + check page activée.
  SELECT project_id, page_config
    INTO v_project_id, v_config
    FROM _project_share_token_resolve(p_token, 'plans', p_password);

  -- Lecture de la config plans (avec fallback default).
  v_scope         := COALESCE(v_config->>'scope', 'all');
  v_show_versions := COALESCE((v_config->>'show_versions')::boolean, false);
  -- selected_plan_ids : peut être un array JSON dans page_configs.plans.
  -- On le convertit en uuid[] côté Postgres ; vide si scope='all'.
  IF v_scope = 'selection' AND jsonb_typeof(v_config->'selected_plan_ids') = 'array' THEN
    SELECT ARRAY(
      SELECT (jsonb_array_elements_text(v_config->'selected_plan_ids'))::uuid
    ) INTO v_selected;
  ELSE
    v_selected := ARRAY[]::uuid[];
  END IF;

  -- Validation de scope (cohérent avec la table dédiée).
  IF v_scope NOT IN ('all', 'selection') THEN
    v_scope := 'all';
  END IF;

  SELECT jsonb_build_object(
    'share', jsonb_build_object(
      'label',         NULL,  -- pas de label par sous-page (porté par token global)
      'scope',         v_scope,
      'show_versions', v_show_versions
    ),
    'project', (
      SELECT jsonb_build_object(
        'id',         p.id,
        'title',      p.title,
        'ref_projet', p.ref_projet,
        'cover_url',  p.cover_url
      )
      FROM projects p WHERE p.id = v_project_id
    ),
    'org', (
      SELECT jsonb_build_object(
        'id',                o.id,
        'display_name',      o.display_name,
        'legal_name',        o.legal_name,
        'tagline',           o.tagline,
        'logo_url_clair',    o.logo_url_clair,
        'logo_url_sombre',   o.logo_url_sombre,
        'logo_banner_url',   o.logo_banner_url,
        'brand_color',       o.brand_color,
        'website_url',       o.website_url
      )
      FROM projects p
      LEFT JOIN organisations o ON o.id = p.org_id
      WHERE p.id = v_project_id
    ),
    'categories', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',         c.id,
          'key',        c.key,
          'label',      c.label,
          'color',      c.color,
          'sort_order', c.sort_order
        ) ORDER BY c.sort_order, c.label
      )
      FROM plan_categories c
      JOIN projects p ON p.org_id = c.org_id
      WHERE p.id = v_project_id
        AND c.is_archived = false
    ), '[]'::jsonb),
    'plans', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',                pl.id,
          'category_id',       pl.category_id,
          'name',              pl.name,
          'description',       pl.description,
          'tags',              pl.tags,
          'storage_path',      pl.storage_path,
          'thumbnail_path',    pl.thumbnail_path,
          'file_type',         pl.file_type,
          'file_size',         pl.file_size,
          'page_count',        pl.page_count,
          'applicable_dates',  pl.applicable_dates,
          'current_version',   pl.current_version,
          'sort_order',        pl.sort_order,
          'created_at',        pl.created_at,
          'versions', CASE
            WHEN v_show_versions THEN COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id',           pv.id,
                  'version_num',  pv.version_num,
                  'storage_path', pv.storage_path,
                  'file_type',    pv.file_type,
                  'file_size',    pv.file_size,
                  'page_count',   pv.page_count,
                  'comment',      pv.comment,
                  'created_at',   pv.created_at
                ) ORDER BY pv.version_num DESC
              )
              FROM plan_versions pv
              WHERE pv.plan_id = pl.id
            ), '[]'::jsonb)
            ELSE '[]'::jsonb
          END
        ) ORDER BY pl.sort_order, pl.created_at
      )
      FROM plans pl
      WHERE pl.project_id = v_project_id
        AND pl.is_archived = false
        AND (
          v_scope = 'all'
          OR (v_scope = 'selection' AND pl.id = ANY(v_selected))
        )
    ), '[]'::jsonb),
    'stats', jsonb_build_object(
      'total_plans', (
        SELECT COUNT(*)
          FROM plans pl
         WHERE pl.project_id = v_project_id
           AND pl.is_archived = false
           AND (
             v_scope = 'all'
             OR (v_scope = 'selection' AND pl.id = ANY(v_selected))
           )
      )
    ),
    'generated_at', now()
  ) INTO v_result;

  PERFORM _project_share_bump(p_token, 'plans');

  RETURN v_result;
END;
$$;


ALTER FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_embauches"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;


ALTER FUNCTION "public"."touch_embauches"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_musique_berceau"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."touch_musique_berceau"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_projet_contenus"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public'
    AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.statut IS DISTINCT FROM OLD.statut THEN
    NEW.decide_at := CASE
      WHEN NEW.statut IN ('en_attente', 'non_shoote') THEN NULL
      ELSE now()
    END;
  END IF;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."touch_projet_contenus"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_creneau_membre_assigne"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_uid uuid;
  v_titre text;
begin
  select c.user_id into v_uid
  from projet_membres pm
  join contacts c on c.id = pm.contact_id
  where pm.id = NEW.membre_id;

  if v_uid is null then return NEW; end if;

  select cr.titre into v_titre
  from projet_deroule_creneaux cr where cr.id = NEW.creneau_id;

  perform _push_creneau(
    array[v_uid], 'creneau_assigne',
    'Nouveau créneau',
    coalesce(v_titre, 'Un créneau t''a été assigné'),
    NEW.creneau_id
  );
  return NEW;
end $$;


ALTER FUNCTION "public"."trg_creneau_membre_assigne"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."trg_creneau_update"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_titre text := coalesce(NEW.titre, 'Créneau');
  v_users uuid[];
begin
  -- 1. Annulation
  if NEW.statut = 'annule' and coalesce(OLD.statut, '') <> 'annule' then
    v_users := array(select _creneau_users(NEW.id));
    perform _push_creneau(v_users, 'creneau_annule', 'Créneau annulé', v_titre, NEW.id);
    return NEW;
  end if;

  -- 2. Décalage horaire ou changement de lieu
  if NEW.heure_debut_min is distinct from OLD.heure_debut_min
     or NEW.heure_fin_min is distinct from OLD.heure_fin_min
     or NEW.lieu_text is distinct from OLD.lieu_text then
    v_users := array(select _creneau_users(NEW.id));
    perform _push_creneau(v_users, 'creneau_modifie', 'Créneau modifié', v_titre, NEW.id);
  end if;

  -- 3. Réassignation à une autre lane cadreur → prévenir le nouveau cadreur
  if NEW.lane_id is distinct from OLD.lane_id then
    perform _push_creneau(
      array(
        select c.user_id
        from projet_deroule_lanes l
        join projet_membres pm on pm.id = l.membre_id
        join contacts c on c.id = pm.contact_id
        where l.id = NEW.lane_id and l.type = 'personne' and c.user_id is not null
      ),
      'creneau_assigne', 'Nouveau créneau', v_titre, NEW.id
    );
  end if;

  return NEW;
end $$;


ALTER FUNCTION "public"."trg_creneau_update"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."app_settings" (
    "key" "text" DEFAULT 'global'::"text" NOT NULL,
    "product_name" "text" NOT NULL,
    "product_tagline" "text",
    "product_url" "text",
    "product_support_email" "text",
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "updated_by" "uuid",
    CONSTRAINT "app_settings_key_check" CHECK (("key" = 'global'::"text"))
);


ALTER TABLE "public"."app_settings" OWNER TO "postgres";


COMMENT ON TABLE "public"."app_settings" IS 'MT-PRE-1.A : Paramètres globaux du produit (catégorie C — globale). Une seule ligne forcée par CHECK. Permet de rebrand le SaaS sans modifier le code.';



CREATE TABLE IF NOT EXISTS "public"."budget_reel" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "devis_line_id" "uuid",
    "date" "date" DEFAULT CURRENT_DATE,
    "fournisseur" "text",
    "description" "text" NOT NULL,
    "montant_ht" numeric DEFAULT 0 NOT NULL,
    "regime" "text",
    "facture_ref" "text",
    "categorie" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "montant_ttc" numeric(10,2),
    "tva_pct" numeric(5,2) DEFAULT 20,
    "justificatif_url" "text",
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "valide" boolean DEFAULT false,
    "paye" boolean DEFAULT false,
    "tva_rate" numeric DEFAULT 20,
    "qonto_ok" boolean DEFAULT false,
    "is_additif" boolean DEFAULT false,
    "bloc_name" "text",
    "lot_id" "uuid"
);


ALTER TABLE "public"."budget_reel" OWNER TO "postgres";


COMMENT ON COLUMN "public"."budget_reel"."lot_id" IS 'Lot de rattachement. Obligatoire pour les additifs (is_additif=true). Pour les entrées liées à une ligne de devis, peut être laissé NULL et dérivé via la jointure.';



CREATE TABLE IF NOT EXISTS "public"."call_sheet_lignes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "call_sheet_id" "uuid" NOT NULL,
    "projet_membre_id" "uuid",
    "nom_affiche" "text",
    "role_affiche" "text",
    "heure_convocation" time without time zone,
    "lieu_rdv" "text",
    "notes" "text",
    "ordre" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."call_sheet_lignes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."call_sheets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "jour_tournage_id" "uuid",
    "date_tournage" "date" NOT NULL,
    "lieu" "text",
    "notes_generales" "text",
    "statut" "text" DEFAULT 'brouillon'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "call_sheets_statut_check" CHECK (("statut" = ANY (ARRAY['brouillon'::"text", 'envoye'::"text", 'confirme'::"text"])))
);


ALTER TABLE "public"."call_sheets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."clients" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "nom_commercial" "text" NOT NULL,
    "contact_name" "text",
    "email" "text",
    "phone" "text",
    "address" "text",
    "siret" "text",
    "tva_number" "text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "raison_sociale" "text",
    "type_client" "text" DEFAULT 'production'::"text",
    "statut" "text" DEFAULT 'actif'::"text",
    "contact_fonction" "text",
    "email_facturation" "text",
    "code_postal" "text",
    "ville" "text",
    "pays" "text" DEFAULT 'France'::"text",
    CONSTRAINT "clients_statut_check" CHECK (("statut" = ANY (ARRAY['actif'::"text", 'inactif'::"text", 'prospect'::"text"]))),
    CONSTRAINT "clients_type_client_check" CHECK (("type_client" = ANY (ARRAY['production'::"text", 'agence'::"text", 'entreprise'::"text", 'institution'::"text", 'association'::"text", 'particulier'::"text"])))
);


ALTER TABLE "public"."clients" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."contacts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "prenom" "text" NOT NULL,
    "email" "text",
    "telephone" "text",
    "adresse" "text",
    "regime" "text" DEFAULT 'Externe'::"text",
    "specialite" "text",
    "tarif_jour_ref" numeric(10,2),
    "iban" "text",
    "siret" "text",
    "notes" "text",
    "actif" boolean DEFAULT true,
    "user_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "default_tva" numeric DEFAULT 0 NOT NULL,
    "date_naissance" "date",
    "address" "text",
    "code_postal" "text",
    "ville" "text",
    "pays" "text" DEFAULT 'France'::"text",
    "taille_tshirt" "text",
    "regime_alimentaire" "text",
    "permis" boolean DEFAULT false,
    "vehicule" boolean DEFAULT false,
    "genre" "text",
    "lieu_naissance" "text",
    "numero_secu" "text",
    "numero_conges_spectacles" "text",
    "visite_medicale_le" "date",
    "impots_pays" "text",
    "abattement_forfaitaire" boolean,
    "bic" "text",
    CONSTRAINT "contacts_impots_pays_check" CHECK ((("impots_pays" IS NULL) OR ("impots_pays" = ANY (ARRAY['france'::"text", 'etranger'::"text"])))),
    CONSTRAINT "contacts_regime_check" CHECK (("regime" = ANY (ARRAY['Intermittent Technicien'::"text", 'Intermittent Artiste'::"text", 'Interne'::"text", 'Externe'::"text", 'Technique'::"text", 'Frais'::"text"])))
);


ALTER TABLE "public"."contacts" OWNER TO "postgres";


COMMENT ON COLUMN "public"."contacts"."default_tva" IS 'Taux de TVA par défaut appliqué quand ce contact est utilisé sur une ligne budget_reel. 0 par défaut (intermittents, salariés). Mettre 20 pour un libéral facturant la TVA.';



COMMENT ON COLUMN "public"."contacts"."impots_pays" IS 'Où la personne déclare ses impôts : france | etranger. NULL = non renseigné.';



COMMENT ON COLUMN "public"."contacts"."abattement_forfaitaire" IS 'Abattement forfaitaire pour frais professionnels. NULL = non renseigné.';



CREATE TABLE IF NOT EXISTS "public"."contenus_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "can_edit" boolean DEFAULT false NOT NULL,
    "password_hash" "text",
    "password_hint" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."contenus_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."contenus_share_tokens" IS 'Liens publics du module Contenus. can_edit=false : suivi photographes. can_edit=true : équipe festival, mot de passe requis.';



CREATE TABLE IF NOT EXISTS "public"."cotisation_config" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "key" "text" NOT NULL,
    "value" numeric NOT NULL,
    "label" "text"
);


ALTER TABLE "public"."cotisation_config" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."crew_members" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "crew_role" "text" NOT NULL,
    "interne" boolean DEFAULT false,
    "person_name" "text",
    "email" "text",
    "phone" "text",
    "statut" "text" DEFAULT 'recherche'::"text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "crew_members_statut_check" CHECK (("statut" = ANY (ARRAY['recherche'::"text", 'contacte'::"text", 'confirme'::"text", 'signe'::"text", 'regle'::"text"])))
);


ALTER TABLE "public"."crew_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."deroule_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "show_sensitive" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."deroule_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."deroule_share_tokens" IS 'Tokens de partage public du déroulé (Vague 2). Un par destinataire / scénario. Accès anonyme via RPC share_deroule_fetch SECURITY DEFINER.';



COMMENT ON COLUMN "public"."deroule_share_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues — jamais en clair côté serveur avant insertion.';



COMMENT ON COLUMN "public"."deroule_share_tokens"."show_sensitive" IS 'Si true (default), expose les notes internes (créneaux + déroulés) et les coordonnées membres (tel/email).';



CREATE TABLE IF NOT EXISTS "public"."devis" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "version_number" integer DEFAULT 1 NOT NULL,
    "title" "text",
    "status" "text" DEFAULT 'brouillon'::"text",
    "tva_rate" numeric DEFAULT 20,
    "acompte_pct" numeric DEFAULT 30,
    "notes" "text",
    "public_token" "uuid" DEFAULT "extensions"."uuid_generate_v4"(),
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "marge_globale_pct" numeric DEFAULT 0,
    "assurance_pct" numeric DEFAULT 0,
    "remise_globale_pct" numeric DEFAULT 0,
    "remise_globale_montant" numeric DEFAULT 0,
    "lot_id" "uuid" NOT NULL,
    "sent_at" timestamp with time zone,
    "accepted_at" timestamp with time zone,
    "refused_at" timestamp with time zone,
    "pdf_snapshot_path" "text",
    "pdf_snapshot_hash" "text",
    "pdf_snapshot_at" timestamp with time zone,
    "message_client" "text",
    "valid_until" timestamp with time zone,
    "refused_reason" "text",
    "last_reminded_at" timestamp with time zone,
    "sent_total_ht" numeric,
    "sent_total_ttc" numeric,
    "sent_by" "uuid",
    CONSTRAINT "devis_status_check" CHECK (("status" = ANY (ARRAY['brouillon'::"text", 'envoye'::"text", 'accepte'::"text", 'refuse'::"text"])))
);


ALTER TABLE "public"."devis" OWNER TO "postgres";


COMMENT ON COLUMN "public"."devis"."tva_rate" IS 'Taux de TVA appliqué au client final sur ce devis. 20 par défaut. 0 si exonération ou intracom.';



COMMENT ON COLUMN "public"."devis"."lot_id" IS 'Lot auquel appartient ce devis. Obligatoire. Les versions V1/V2/V3 d''un même contrat partagent le même lot_id.';



CREATE TABLE IF NOT EXISTS "public"."devis_audit" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "actor_id" "uuid",
    "actor_name" "text",
    "op" "text" NOT NULL,
    "entity" "text" NOT NULL,
    "entity_id" "uuid",
    "entity_label" "text",
    "changes" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "devis_audit_entity_check" CHECK (("entity" = ANY (ARRAY['devis'::"text", 'category'::"text", 'line'::"text"]))),
    CONSTRAINT "devis_audit_op_check" CHECK (("op" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);


ALTER TABLE "public"."devis_audit" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_audit_seen" (
    "user_id" "uuid" NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "last_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."devis_audit_seen" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_categories" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "dans_marge" boolean DEFAULT true NOT NULL,
    "notes" "text"
);

ALTER TABLE ONLY "public"."devis_categories" REPLICA IDENTITY FULL;


ALTER TABLE "public"."devis_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_ligne_membres" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "devis_line_id" "uuid" NOT NULL,
    "projet_membre_id" "uuid" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."devis_ligne_membres" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_lines" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "category_id" "uuid",
    "ref" "text",
    "produit" "text",
    "description" "text",
    "regime" "text" DEFAULT 'Prestation facturée'::"text",
    "use_line" boolean DEFAULT true,
    "interne" boolean DEFAULT false,
    "cout_egal_vente" boolean DEFAULT false,
    "dans_marge" boolean DEFAULT true,
    "quantite" numeric DEFAULT 1,
    "unite" "text" DEFAULT 'F'::"text",
    "tarif_ht" numeric DEFAULT 0,
    "remise_pct" numeric DEFAULT 0,
    "sort_order" integer DEFAULT 0,
    "cout_ht" numeric DEFAULT 0,
    "is_crew" boolean DEFAULT false,
    "nb" numeric DEFAULT 1,
    "fournisseur_id" "uuid",
    CONSTRAINT "devis_lines_regime_check" CHECK (("regime" = ANY (ARRAY['Intermittent Technicien'::"text", 'Intermittent Artiste'::"text", 'Ext. Intermittent'::"text", 'Interne'::"text", 'Externe'::"text", 'Technique'::"text", 'Frais'::"text", 'Salarié CDD'::"text", 'Prestation facturée'::"text", 'Location matériel'::"text", 'Frais divers'::"text", 'Prestation'::"text", 'Intermittent'::"text"])))
);

ALTER TABLE ONLY "public"."devis_lines" REPLICA IDENTITY FULL;


ALTER TABLE "public"."devis_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_lots" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "public_token" "uuid" DEFAULT "extensions"."uuid_generate_v4"()
);


ALTER TABLE "public"."devis_lots" OWNER TO "postgres";


COMMENT ON TABLE "public"."devis_lots" IS 'Lot de prestation d''un projet. Un projet peut avoir plusieurs lots facturés indépendamment (ex: "Aftermovie", "Social media"). Le statut du lot est dérivé côté front depuis les statuts des devis qu''il contient.';



COMMENT ON COLUMN "public"."devis_lots"."archived" IS 'Lot archivé : n''apparaît plus dans les sélecteurs, mais son contenu (devis, factures) reste accessible en lecture.';



CREATE TABLE IF NOT EXISTS "public"."devis_public_events" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "user_agent" "text",
    "meta" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "devis_public_events_type_check" CHECK (("type" = ANY (ARRAY['view'::"text", 'download'::"text", 'accept'::"text", 'refuse'::"text"])))
);


ALTER TABLE "public"."devis_public_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."devis_signatures" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "devis_id" "uuid" NOT NULL,
    "provider" "text" DEFAULT 'universign'::"text" NOT NULL,
    "transaction_id" "text" NOT NULL,
    "signer_name" "text" NOT NULL,
    "signer_email" "text" NOT NULL,
    "signer_fonction" "text",
    "status" "text" DEFAULT 'started'::"text" NOT NULL,
    "signed_pdf_path" "text",
    "proof" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "devis_signatures_status_check" CHECK (("status" = ANY (ARRAY['started'::"text", 'signed'::"text", 'refused'::"text", 'expired'::"text", 'failed'::"text", 'canceled'::"text"])))
);


ALTER TABLE "public"."devis_signatures" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."embauche_couts" (
    "embauche_id" "uuid" NOT NULL,
    "cout_reel_mm" numeric(12,2),
    "cout_reel_source" "text" DEFAULT 'estime'::"text" NOT NULL,
    "frais_dossier_cout" numeric(10,2),
    "note" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "net_reel_mm" numeric(12,2),
    CONSTRAINT "embauche_couts_cout_reel_mm_check" CHECK ((("cout_reel_mm" IS NULL) OR ("cout_reel_mm" >= (0)::numeric))),
    CONSTRAINT "embauche_couts_cout_reel_source_check" CHECK (("cout_reel_source" = ANY (ARRAY['estime'::"text", 'movinmotion'::"text", 'manuel'::"text"]))),
    CONSTRAINT "embauche_couts_net_reel_mm_check" CHECK ((("net_reel_mm" IS NULL) OR ("net_reel_mm" >= (0)::numeric)))
);


ALTER TABLE "public"."embauche_couts" OWNER TO "postgres";


COMMENT ON TABLE "public"."embauche_couts" IS 'Coût employeur réel. Lecture réservée aux admins, sauf dossier en mode frais_reels où le coût est le montant facturé.';



COMMENT ON COLUMN "public"."embauche_couts"."net_reel_mm" IS 'Net à payer relevé sur le bulletin, hors frais professionnels non soumis. NULL = estimé depuis taux_cotisations_salariales.';



CREATE TABLE IF NOT EXISTS "public"."embauche_dossiers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "client_id" "uuid",
    "project_id" "uuid",
    "mode" "text" NOT NULL,
    "coef_vente" numeric(6,4) DEFAULT 0.80 NOT NULL,
    "convention" "text",
    "type_projet" "text",
    "numero_objet" "text",
    "resume" "text",
    "lieu" "text",
    "statut" "text" DEFAULT 'en_cours'::"text" NOT NULL,
    "date_debut" "date",
    "date_fin" "date",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "bon_commande" "text",
    "facture_envoyee_le" "date",
    "facture_payee_le" "date",
    "salaires_verses_le" "date",
    "cotisations_provisionnees_le" "date",
    "cotisations_prelevees_le" "date",
    CONSTRAINT "embauche_dossiers_coef_mode" CHECK ((("mode" <> 'frais_reels'::"text") OR ("coef_vente" = (0)::numeric))),
    CONSTRAINT "embauche_dossiers_coef_vente_check" CHECK (("coef_vente" >= (0)::numeric)),
    CONSTRAINT "embauche_dossiers_mode_check" CHECK (("mode" = ANY (ARRAY['portage'::"text", 'frais_reels'::"text"]))),
    CONSTRAINT "embauche_dossiers_statut_check" CHECK (("statut" = ANY (ARRAY['brouillon'::"text", 'en_cours'::"text", 'termine'::"text", 'archive'::"text"])))
);


ALTER TABLE "public"."embauche_dossiers" OWNER TO "postgres";


COMMENT ON TABLE "public"."embauche_dossiers" IS 'Dossier de suivi d''embauches intermittentes. Autonome, avec lien optionnel vers un projet Desk.';



COMMENT ON COLUMN "public"."embauche_dossiers"."mode" IS 'portage = coefficient de vente appliqué · frais_reels = facturation au coût réel (coef forcé à 0).';



COMMENT ON COLUMN "public"."embauche_dossiers"."convention" IS 'Convention collective par IDCC : 2642 (production audiovisuelle) ou 3252 (entreprises au service de la création et de l''événement).';



COMMENT ON COLUMN "public"."embauche_dossiers"."numero_objet" IS 'Numéro d''objet France Travail, récupéré sur le portail employeur.';



COMMENT ON COLUMN "public"."embauche_dossiers"."bon_commande" IS 'Bon de commande ou référence projet côté client, pour la facturation.';



COMMENT ON COLUMN "public"."embauche_dossiers"."facture_envoyee_le" IS 'Date d''envoi de la facture au client. NULL = pas encore envoyée.';



COMMENT ON COLUMN "public"."embauche_dossiers"."facture_payee_le" IS 'Date d''encaissement. C''est elle qui déclenche le versement des salaires.';



COMMENT ON COLUMN "public"."embauche_dossiers"."salaires_verses_le" IS 'Date de versement des nets aux intermittents.';



COMMENT ON COLUMN "public"."embauche_dossiers"."cotisations_provisionnees_le" IS 'Date de mise de côté des cotisations sociales, avant prélèvement par les organismes.';



COMMENT ON COLUMN "public"."embauche_dossiers"."cotisations_prelevees_le" IS 'Date à laquelle les organismes ont prélevé les cotisations mises de côté. Solde le dossier.';



CREATE TABLE IF NOT EXISTS "public"."embauche_fiche_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "dossier_id" "uuid" NOT NULL,
    "embauche_id" "uuid",
    "token" "text" NOT NULL,
    "label" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "usage_count" integer DEFAULT 0 NOT NULL,
    "usage_max" integer DEFAULT 200 NOT NULL,
    "last_used_at" timestamp with time zone
);


ALTER TABLE "public"."embauche_fiche_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."embauche_fiche_tokens" IS 'Liens de collecte de la fiche intermittent. embauche_id NULL = lien général diffusable.';



CREATE TABLE IF NOT EXISTS "public"."embauche_fiches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "dossier_id" "uuid" NOT NULL,
    "token_id" "uuid",
    "embauche_id" "uuid",
    "nom" "text" NOT NULL,
    "prenom" "text",
    "email" "text",
    "telephone" "text",
    "genre" "text",
    "date_naissance" "date",
    "lieu_naissance" "text",
    "numero_secu" "text",
    "numero_conges_spectacles" "text",
    "visite_medicale_le" "date",
    "impots_pays" "text",
    "abattement_forfaitaire" boolean,
    "iban" "text",
    "bic" "text",
    "adresse" "text",
    "code_postal" "text",
    "ville" "text",
    "pays" "text",
    "pieces" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "statut" "text" DEFAULT 'en_attente'::"text" NOT NULL,
    "contact_id" "uuid",
    "traite_le" timestamp with time zone,
    "traite_par" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "embauche_fiches_statut_check" CHECK (("statut" = ANY (ARRAY['en_attente'::"text", 'appliquee'::"text", 'ignoree'::"text"])))
);


ALTER TABLE "public"."embauche_fiches" OWNER TO "postgres";


COMMENT ON TABLE "public"."embauche_fiches" IS 'Fiches envoyées par les intermittents. Rien n''entre dans l''annuaire sans embauche_fiche_appliquer.';



CREATE TABLE IF NOT EXISTS "public"."embauche_frais" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "embauche_id" "uuid" NOT NULL,
    "type" "text" DEFAULT 'repas'::"text" NOT NULL,
    "libelle" "text",
    "montant" numeric(10,2) DEFAULT 0 NOT NULL,
    "nombre" numeric(8,2) DEFAULT 1 NOT NULL,
    "soumis_cotisations" boolean DEFAULT false NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "embauche_frais_nombre_check" CHECK (("nombre" >= (0)::numeric)),
    CONSTRAINT "embauche_frais_type_check" CHECK (("type" = ANY (ARRAY['repas'::"text", 'defraiement'::"text", 'ik'::"text", 'transport'::"text", 'prime'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."embauche_frais" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."embauche_jours" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "embauche_id" "uuid" NOT NULL,
    "date_jour" "date" NOT NULL,
    "heures" numeric(6,2) DEFAULT 8 NOT NULL,
    "heure_debut" time without time zone,
    "heure_fin" time without time zone,
    "nature" "text" DEFAULT 'normal'::"text" NOT NULL,
    "heures_nuit" numeric(6,2) DEFAULT 0 NOT NULL,
    CONSTRAINT "embauche_jours_heures_check" CHECK ((("heures" >= (0)::numeric) AND ("heures" <= (24)::numeric))),
    CONSTRAINT "embauche_jours_heures_nuit_check" CHECK (("heures_nuit" >= (0)::numeric)),
    CONSTRAINT "embauche_jours_nature_check" CHECK (("nature" = ANY (ARRAY['normal'::"text", 'dimanche'::"text", 'ferie'::"text"])))
);


ALTER TABLE "public"."embauche_jours" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."embauche_majorations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "embauche_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "semaine" "date",
    "taux" integer NOT NULL,
    "heures" numeric(6,2) DEFAULT 0 NOT NULL,
    CONSTRAINT "embauche_majorations_heures_check" CHECK (("heures" >= (0)::numeric)),
    CONSTRAINT "embauche_majorations_kind_check" CHECK (("kind" = ANY (ARRAY['sup'::"text", 'autre'::"text"]))),
    CONSTRAINT "embauche_majorations_semaine_kind" CHECK (((("kind" = 'sup'::"text") AND ("semaine" IS NOT NULL)) OR (("kind" = 'autre'::"text") AND ("semaine" IS NULL)))),
    CONSTRAINT "embauche_majorations_taux_check" CHECK (("taux" = ANY (ARRAY[125, 130, 150, 175, 200])))
);


ALTER TABLE "public"."embauche_majorations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."embauche_params" (
    "org_id" "uuid" NOT NULL,
    "seuil_hs_hebdo" numeric(5,2) DEFAULT 35 NOT NULL,
    "maj_hs" numeric(6,4) DEFAULT 0.25 NOT NULL,
    "maj_dimanche" numeric(6,4) DEFAULT 1.00 NOT NULL,
    "maj_ferie" numeric(6,4) DEFAULT 1.00 NOT NULL,
    "maj_nuit" numeric(6,4) DEFAULT 0.25 NOT NULL,
    "nuit_debut" time without time zone DEFAULT '00:00:00'::time without time zone NOT NULL,
    "nuit_fin" time without time zone DEFAULT '06:00:00'::time without time zone NOT NULL,
    "taux_charges_estime" numeric(6,4) DEFAULT 0.65 NOT NULL,
    "coef_vente_defaut" numeric(6,4) DEFAULT 0.80 NOT NULL,
    "frais_dossier_facture_defaut" numeric(10,2) DEFAULT 25 NOT NULL,
    "frais_dossier_cout_defaut" numeric(10,2) DEFAULT 20 NOT NULL,
    "feries_extra" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "convention" "text" DEFAULT '2642'::"text" NOT NULL,
    "taux_cotisations_salariales" numeric(6,4) DEFAULT 0.23 NOT NULL,
    CONSTRAINT "embauche_params_taux_cotisations_salariales_check" CHECK ((("taux_cotisations_salariales" >= (0)::numeric) AND ("taux_cotisations_salariales" < (1)::numeric)))
);


ALTER TABLE "public"."embauche_params" OWNER TO "postgres";


COMMENT ON TABLE "public"."embauche_params" IS 'Règles de majoration et tarifs par défaut du module Embauches, par organisation.';



COMMENT ON COLUMN "public"."embauche_params"."nuit_debut" IS 'Début de la plage de nuit. Minuit par défaut (CCN production audiovisuelle).';



COMMENT ON COLUMN "public"."embauche_params"."nuit_fin" IS 'Fin de la plage de nuit. 6 h par défaut.';



COMMENT ON COLUMN "public"."embauche_params"."convention" IS 'Convention collective par IDCC (2642, 3252). Une ligne par convention : les majorations et le seuil d''heures supplémentaires ne sont pas les mêmes.';



COMMENT ON COLUMN "public"."embauche_params"."taux_cotisations_salariales" IS 'Part salariale estimée du brut (≈ 23 % pour un intermittent). Sert au net estimé tant que le bulletin n''est pas saisi.';



CREATE TABLE IF NOT EXISTS "public"."embauches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "dossier_id" "uuid" NOT NULL,
    "contact_id" "uuid",
    "nom" "text" DEFAULT ''::"text" NOT NULL,
    "prenom" "text",
    "email" "text",
    "telephone" "text",
    "poste_france_travail" "text",
    "libelle_poste" "text",
    "statut_categoriel" "text",
    "type_oeuvre" "text",
    "taux" numeric(10,2) DEFAULT 0 NOT NULL,
    "unite_taux" "text" DEFAULT 'jour_8h'::"text" NOT NULL,
    "coef_vente" numeric(6,4),
    "infos_recues" boolean DEFAULT false NOT NULL,
    "contrat_fait" boolean DEFAULT false NOT NULL,
    "contrat_signe" boolean DEFAULT false NOT NULL,
    "frais_dossier_actif" boolean DEFAULT true NOT NULL,
    "frais_dossier_facture" numeric(10,2),
    "remarques" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "embauches_coef_vente_check" CHECK ((("coef_vente" IS NULL) OR ("coef_vente" >= (0)::numeric))),
    CONSTRAINT "embauches_taux_check" CHECK (("taux" >= (0)::numeric)),
    CONSTRAINT "embauches_type_oeuvre_check" CHECK ((("type_oeuvre" IS NULL) OR ("type_oeuvre" = ANY (ARRAY['fiction'::"text", 'flux'::"text", 'hors_fiction_flux'::"text"])))),
    CONSTRAINT "embauches_unite_taux_check" CHECK (("unite_taux" = ANY (ARRAY['jour_7h'::"text", 'jour_8h'::"text", 'semaine_35h'::"text", 'semaine_39h'::"text", 'heure'::"text"])))
);


ALTER TABLE "public"."embauches" OWNER TO "postgres";


COMMENT ON COLUMN "public"."embauches"."type_oeuvre" IS 'Abandonné le 03/12 : les minima de la grille sont tous proposés, le type d''œuvre ne conditionne plus rien. Conservé pour l''historique.';



COMMENT ON COLUMN "public"."embauches"."coef_vente" IS 'Surcharge du coefficient du dossier. NULL = on suit le dossier.';



CREATE TABLE IF NOT EXISTS "public"."equipe_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "scope" "text" DEFAULT 'all'::"text" NOT NULL,
    "lot_id" "uuid",
    "show_sensitive" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "equipe_share_scope_lot_check" CHECK (((("scope" = 'all'::"text") AND ("lot_id" IS NULL)) OR (("scope" = 'lot'::"text") AND ("lot_id" IS NOT NULL)))),
    CONSTRAINT "equipe_share_tokens_scope_check" CHECK (("scope" = ANY (ARRAY['all'::"text", 'lot'::"text"])))
);


ALTER TABLE "public"."equipe_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."equipe_share_tokens" IS 'Tokens de partage public techlist (EQUIPE-P4.2). Un par destinataire / scénario. Accès anonyme via RPC share_equipe_fetch SECURITY DEFINER.';



COMMENT ON COLUMN "public"."equipe_share_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues — jamais en clair côté serveur avant insertion.';



COMMENT ON COLUMN "public"."equipe_share_tokens"."scope" IS 'all = tous lots, lot = un seul lot (lot_id requis). Filtrage strict côté RPC : en mode lot, les attributions ad-hoc sont masquées.';



COMMENT ON COLUMN "public"."equipe_share_tokens"."show_sensitive" IS 'Si true, expose tel + email + adresse via la RPC publique. Default true (décision produit P4).';



CREATE TABLE IF NOT EXISTS "public"."event_devis_lines" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "devis_line_id" "uuid" NOT NULL,
    "quantity" numeric,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."event_devis_lines" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_members" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "event_id" "uuid" NOT NULL,
    "profile_id" "uuid",
    "crew_member_id" "uuid",
    "role" "text",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "event_members_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text", 'declined'::"text", 'tentative'::"text"]))),
    CONSTRAINT "event_members_xor" CHECK (((("profile_id" IS NOT NULL) AND ("crew_member_id" IS NULL)) OR (("profile_id" IS NULL) AND ("crew_member_id" IS NOT NULL))))
);


ALTER TABLE "public"."event_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."event_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "slug" "text",
    "label" "text" NOT NULL,
    "color" "text" DEFAULT '#64748B'::"text" NOT NULL,
    "icon" "text",
    "category" "text" DEFAULT 'autre'::"text" NOT NULL,
    "default_all_day" boolean DEFAULT false NOT NULL,
    "default_duration_min" integer,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_system" boolean DEFAULT false NOT NULL,
    "archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "event_types_category_check" CHECK (("category" = ANY (ARRAY['pre_prod'::"text", 'tournage'::"text", 'post_prod'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."event_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "lot_id" "uuid",
    "type_id" "uuid",
    "location_id" "uuid",
    "title" "text" NOT NULL,
    "description" "text",
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone NOT NULL,
    "all_day" boolean DEFAULT false NOT NULL,
    "tz" "text" DEFAULT 'Europe/Paris'::"text" NOT NULL,
    "rrule" "jsonb",
    "rrule_exdates" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "color_override" "text",
    "notes" "text",
    "external_url" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "source" "text",
    "livrable_etape_id" "uuid",
    "projet_phase_id" "uuid",
    "metadata" "jsonb",
    CONSTRAINT "events_dates_ordered" CHECK (("ends_at" >= "starts_at")),
    CONSTRAINT "events_source_fk_consistency" CHECK (((("source" = 'livrable_etape'::"text") AND ("livrable_etape_id" IS NOT NULL) AND ("projet_phase_id" IS NULL)) OR (("source" = 'projet_phase'::"text") AND ("projet_phase_id" IS NOT NULL) AND ("livrable_etape_id" IS NULL)) OR (("source" ~~ 'project_periode_%'::"text") AND ("livrable_etape_id" IS NULL) AND ("projet_phase_id" IS NULL)) OR ((("source" IS NULL) OR ("source" = 'manual'::"text")) AND ("livrable_etape_id" IS NULL) AND ("projet_phase_id" IS NULL)))),
    CONSTRAINT "events_source_valid" CHECK ((("source" IS NULL) OR ("source" = ANY (ARRAY['manual'::"text", 'livrable_etape'::"text", 'projet_phase'::"text"])) OR ("source" ~~ 'project_periode_%'::"text")))
);


ALTER TABLE "public"."events" OWNER TO "postgres";


COMMENT ON COLUMN "public"."events"."source" IS 'Origine de l''event : null/''manual'' = créé via planning, ''livrable_etape'' = miroir d''une étape post-prod, ''projet_phase'' = miroir d''une phase projet. Cf. LIV-4.';



COMMENT ON COLUMN "public"."events"."metadata" IS 'Données auxiliaires (jsonb). Pour les projections sourcées projet : { source, range_index, range_start, range_end, readonly_reason }. Pour les events miroir LIV/phases : champs additionnels au besoin.';



CREATE TABLE IF NOT EXISTS "public"."factures" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "devis_id" "uuid",
    "type" "text" NOT NULL,
    "numero" "text",
    "objet" "text",
    "montant_ht" numeric(10,2) DEFAULT 0 NOT NULL,
    "tva_pct" numeric(5,2) DEFAULT 20,
    "montant_ttc" numeric(10,2) GENERATED ALWAYS AS ("round"(("montant_ht" * ((1)::numeric + ("tva_pct" / (100)::numeric))), 2)) STORED,
    "statut" "text" DEFAULT 'planifiee'::"text",
    "date_emission" "date",
    "date_envoi" "date",
    "delai_paiement" integer DEFAULT 30,
    "date_echeance" "date",
    "date_reglement" "date",
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "qonto_url" "text",
    "lot_id" "uuid",
    CONSTRAINT "factures_statut_check" CHECK (("statut" = ANY (ARRAY['planifiee'::"text", 'emise'::"text", 'reglee'::"text", 'annulee'::"text"]))),
    CONSTRAINT "factures_type_check" CHECK (("type" = ANY (ARRAY['acompte'::"text", 'acompte_intermediaire'::"text", 'solde'::"text", 'globale'::"text"])))
);


ALTER TABLE "public"."factures" OWNER TO "postgres";


COMMENT ON COLUMN "public"."factures"."lot_id" IS 'Lot commercial auquel la facture est rattachée. Nullable (facture hors lot possible, ex : acompte avant signature). Quand définie avec devis_id, doit correspondre à devis.lot_id (invariant applicatif, non contraint en DB).';



CREATE TABLE IF NOT EXISTS "public"."feedback_attachments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_id" "uuid" NOT NULL,
    "file_path" "text" NOT NULL,
    "file_name" "text" NOT NULL,
    "mime_type" "text",
    "size_bytes" bigint,
    "uploaded_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."feedback_attachments" REPLICA IDENTITY FULL;


ALTER TABLE "public"."feedback_attachments" OWNER TO "postgres";


COMMENT ON TABLE "public"."feedback_attachments" IS 'FEEDBACK — Fichiers joints à un ticket (screenshots, refs visuelles). Path dans le bucket Storage privé feedback, signed URLs à la demande.';



CREATE TABLE IF NOT EXISTS "public"."feedback_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "feedback_comments_body_check" CHECK ((("length"("body") >= 1) AND ("length"("body") <= 2000)))
);

ALTER TABLE ONLY "public"."feedback_comments" REPLICA IDENTITY FULL;


ALTER TABLE "public"."feedback_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."feedback_comments" IS 'FEEDBACK — Fil de discussion sur un ticket. Auteur ticket + admins peuvent ajouter. Édition/suppression réservée à l''auteur du comment.';



CREATE TABLE IF NOT EXISTS "public"."feedback_tickets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "type" "text" NOT NULL,
    "user_id" "uuid",
    "page" "text",
    "category" "text",
    "title" "text" NOT NULL,
    "description" "text" NOT NULL,
    "steps_to_reproduce" "text",
    "priority" "text" DEFAULT 'normal'::"text" NOT NULL,
    "status" "text" DEFAULT 'proposed'::"text" NOT NULL,
    "duplicate_of" "uuid",
    "context_metadata" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "feedback_tickets_description_check" CHECK ((("length"("description") >= 1) AND ("length"("description") <= 8000))),
    CONSTRAINT "feedback_tickets_priority_check" CHECK (("priority" = ANY (ARRAY['urgent'::"text", 'normal'::"text", 'nice_to_have'::"text"]))),
    CONSTRAINT "feedback_tickets_status_check" CHECK (("status" = ANY (ARRAY['proposed'::"text", 'in_progress'::"text", 'done'::"text"]))),
    CONSTRAINT "feedback_tickets_title_check" CHECK ((("length"("title") >= 1) AND ("length"("title") <= 200))),
    CONSTRAINT "feedback_tickets_type_check" CHECK (("type" = ANY (ARRAY['bug'::"text", 'idea'::"text"])))
);

ALTER TABLE ONLY "public"."feedback_tickets" REPLICA IDENTITY FULL;


ALTER TABLE "public"."feedback_tickets" OWNER TO "postgres";


COMMENT ON TABLE "public"."feedback_tickets" IS 'FEEDBACK — Tickets bug/idée signalés par l''équipe sur DESK. User voit ses propres tickets, admin/charge_prod voit tout. 3 statuts : proposed → in_progress → done.';



CREATE TABLE IF NOT EXISTS "public"."fournisseurs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "nom" "text" NOT NULL,
    "type" "text",
    "siret" "text",
    "email" "text",
    "phone" "text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "default_tva" numeric DEFAULT 20 NOT NULL,
    "org_id" "uuid" NOT NULL,
    "actif" boolean DEFAULT true,
    "couleur" "text",
    "is_loueur_matos" boolean DEFAULT false NOT NULL
);


ALTER TABLE "public"."fournisseurs" OWNER TO "postgres";


COMMENT ON COLUMN "public"."fournisseurs"."default_tva" IS 'Taux de TVA par défaut appliqué quand ce fournisseur est utilisé sur une ligne budget_reel ou un additif. 20 par défaut. 0 pour un fournisseur étranger ou exonéré.';



COMMENT ON COLUMN "public"."fournisseurs"."couleur" IS 'Couleur hex (#22c55e, #eab308...) pour affichage badge dans l''outil Matériel. Null = couleur par défaut.';



COMMENT ON COLUMN "public"."fournisseurs"."is_loueur_matos" IS 'Si true, apparaît dans le dropdown loueur des listes matériel. Permet de séparer les loueurs (CAPTIV, PUZZLE...) des autres fournisseurs (traiteur, déco, etc.).';



CREATE TABLE IF NOT EXISTS "public"."grille_cc" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "intitule" "text" NOT NULL,
    "filiere" "text",
    "niveau" "text",
    "type_contrat" "text",
    "journee_min" numeric,
    "semaine_min" numeric,
    "mois_min" numeric
);


ALTER TABLE "public"."grille_cc" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ical_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "token" "text" NOT NULL,
    "org_id" "uuid" NOT NULL,
    "project_id" "uuid",
    "user_id" "uuid",
    "label" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    CONSTRAINT "ical_tokens_scope_xor" CHECK (((("project_id" IS NOT NULL) AND ("user_id" IS NULL)) OR (("project_id" IS NULL) AND ("user_id" IS NOT NULL))))
);


ALTER TABLE "public"."ical_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."invitations_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "contact_id" "uuid",
    "email" "text" NOT NULL,
    "full_name" "text",
    "role" "text",
    "mode" "text" NOT NULL,
    "invited_by" "uuid",
    "invited_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "accepted_at" timestamp with time zone,
    "last_resent_at" timestamp with time zone,
    "resend_count" integer DEFAULT 0 NOT NULL,
    "notes" "text",
    CONSTRAINT "invitations_log_mode_check" CHECK (("mode" = ANY (ARRAY['email'::"text", 'link'::"text"])))
);


ALTER TABLE "public"."invitations_log" OWNER TO "postgres";


COMMENT ON TABLE "public"."invitations_log" IS 'Chantier 4C.2 : trace des invitations envoyées aux contacts crew (pending/accepted).';



CREATE TABLE IF NOT EXISTS "public"."jours_tournage" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "phase_id" "uuid",
    "date_tournage" "date" NOT NULL,
    "lieu" "text",
    "sequences" "text",
    "notes" "text",
    "ordre" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."jours_tournage" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."livrable_blocks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "prefixe" "text",
    "couleur" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "devis_lot_id" "uuid",
    CONSTRAINT "livrable_blocks_prefixe_check" CHECK ((("prefixe" IS NULL) OR (("length"("prefixe") >= 1) AND ("length"("prefixe") <= 4))))
);


ALTER TABLE "public"."livrable_blocks" OWNER TO "postgres";


COMMENT ON TABLE "public"."livrable_blocks" IS 'Regroupement de livrables d''un projet (ex "AFTERMOVIE / RÉCAP", "SNACK CONTENT"). Soft delete via deleted_at. Le préfixe (1-4 chars) sert à la numérotation auto.';



COMMENT ON COLUMN "public"."livrable_blocks"."prefixe" IS 'Préfixe court (ex "A", "S", "C", "REC") utilisé pour générer le numéro par défaut des livrables ("A1", "S12"…). Override possible sur chaque livrable.';



COMMENT ON COLUMN "public"."livrable_blocks"."couleur" IS 'Couleur hex (#22c55e…) pour les en-têtes / badges du bloc dans l''UI et le PDF.';



COMMENT ON COLUMN "public"."livrable_blocks"."devis_lot_id" IS 'Lot du devis auquel ce bloc est rattaché. NULL = générique (apparaît sur tous les devis du projet). LIV-19.';



CREATE TABLE IF NOT EXISTS "public"."livrable_etapes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "livrable_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "kind" "text" DEFAULT 'autre'::"text" NOT NULL,
    "date_debut" "date" NOT NULL,
    "date_fin" "date" NOT NULL,
    "assignee_profile_id" "uuid",
    "couleur" "text",
    "notes" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "event_id" "uuid",
    "is_event" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "assignee_external" "text",
    "event_type_id" "uuid",
    "deleted_at" timestamp with time zone,
    CONSTRAINT "livrable_etapes_dates_ordered" CHECK (("date_fin" >= "date_debut")),
    CONSTRAINT "livrable_etapes_kind_check" CHECK (("kind" = ANY (ARRAY['production'::"text", 'da'::"text", 'montage'::"text", 'sound'::"text", 'delivery'::"text", 'feedback'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."livrable_etapes" OWNER TO "postgres";


COMMENT ON TABLE "public"."livrable_etapes" IS 'Étape du pipeline post-prod d''un livrable (ex "Edit/Motion 14-15", "DA 16", "Envoi V0 17"). Event planning miroir via event_id (1-1, étape = owner).';



COMMENT ON COLUMN "public"."livrable_etapes"."kind" IS '7 catégories pour swimlanes Vague 2 et code couleur : production | da | montage | sound | delivery | feedback | autre.';



COMMENT ON COLUMN "public"."livrable_etapes"."is_event" IS 'Si true, un event planning miroir est créé/maintenu via event_id. Si false, l''étape est purement interne au pipeline livrable.';



COMMENT ON COLUMN "public"."livrable_etapes"."assignee_external" IS 'Nom d''un responsable externe en texte libre (freelance, presta hors équipe). Coexiste avec assignee_profile_id (référence interne). Si les deux sont remplis, c''est `assignee_profile_id` qui prime côté UI.';



COMMENT ON COLUMN "public"."livrable_etapes"."deleted_at" IS 'Soft delete (LIV-20). NULL = actif, sinon date de mise en corbeille.';



CREATE TABLE IF NOT EXISTS "public"."livrable_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "config" "jsonb" DEFAULT "jsonb_build_object"('calendar_level', 'hidden', 'show_periodes', true, 'show_envoi_prevu', true, 'show_feedback', true) NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."livrable_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."livrable_share_tokens" IS 'Tokens de partage public livrables (LIV-24). Un par destinataire / scénario. Accès anonyme via RPC share_livrables_fetch SECURITY DEFINER. Pattern aligné sur matos_check_tokens.';



COMMENT ON COLUMN "public"."livrable_share_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues — jamais en clair côté serveur avant insertion.';



COMMENT ON COLUMN "public"."livrable_share_tokens"."config" IS 'Toggles côté client. calendar_level: hidden|milestones|phases. show_periodes/show_envoi_prevu/show_feedback: booleans.';



CREATE TABLE IF NOT EXISTS "public"."livrable_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "livrable_id" "uuid" NOT NULL,
    "numero_label" "text" NOT NULL,
    "date_envoi" "date",
    "lien_frame" "text",
    "statut_validation" "text" DEFAULT 'en_attente'::"text" NOT NULL,
    "feedback_client" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "deleted_at" timestamp with time zone,
    "date_envoi_prevu" "date",
    CONSTRAINT "livrable_versions_statut_validation_check" CHECK (("statut_validation" = ANY (ARRAY['en_attente'::"text", 'retours_a_integrer'::"text", 'valide'::"text", 'rejete'::"text"])))
);


ALTER TABLE "public"."livrable_versions" OWNER TO "postgres";


COMMENT ON TABLE "public"."livrable_versions" IS 'Historique des versions envoyées au client pour un livrable (V0, V1, VDEF…). Trace les retours et la validation. Suppression physique (pas de soft delete).';



COMMENT ON COLUMN "public"."livrable_versions"."numero_label" IS 'Label texte libre ("V0", "V1", "VDEF", "V2 motion"). Pas d''auto-incrément pour permettre toutes les conventions terrain.';



COMMENT ON COLUMN "public"."livrable_versions"."deleted_at" IS 'Soft delete (LIV-20). NULL = actif, sinon date de mise en corbeille.';



COMMENT ON COLUMN "public"."livrable_versions"."date_envoi_prevu" IS 'Date prévisionnelle d''envoi de la version. Différente de date_envoi qui est posée au moment de l''envoi réel. Utilisée pour les marqueurs planning/Gantt/PDF.';



CREATE TABLE IF NOT EXISTS "public"."livrables" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "block_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "numero" "text" NOT NULL,
    "nom" "text" NOT NULL,
    "format" "text",
    "duree" "text",
    "version_label" "text",
    "statut" "text" DEFAULT 'brief'::"text" NOT NULL,
    "projet_dav" "text",
    "assignee_profile_id" "uuid",
    "assignee_external" "text",
    "date_livraison" "date",
    "lien_frame" "text",
    "lien_drive" "text",
    "devis_lot_id" "uuid",
    "notes" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "hidden_in_musique" boolean DEFAULT false NOT NULL,
    CONSTRAINT "livrables_statut_check" CHECK (("statut" = ANY (ARRAY['brief'::"text", 'en_cours'::"text", 'a_valider'::"text", 'valide'::"text", 'livre'::"text", 'archive'::"text"])))
);


ALTER TABLE "public"."livrables" OWNER TO "postgres";


COMMENT ON TABLE "public"."livrables" IS 'Entité principale du chantier Livrables : une obligation de livraison (vidéo, snack, récap…) à une date, dans un format/durée, avec un assignee. project_id dénormalisé pour RLS rapide.';



COMMENT ON COLUMN "public"."livrables"."numero" IS 'Identifiant court ("A1", "S12", "C4*"). Auto-généré (préfixe bloc + index libre) à la création, override possible. Unique par bloc parmi les non-supprimés.';



COMMENT ON COLUMN "public"."livrables"."version_label" IS 'Label texte libre de la version courante affichée dans la liste : "V1", "V3", "V3*", "??". Distinct de l''entité livrable_versions qui historise les envois.';



COMMENT ON COLUMN "public"."livrables"."statut" IS '6 états : brief (créé, pas démarré) | en_cours (montage) | a_valider (envoyé client) | valide (retours OK) | livre (master remis) | archive (clôt, hors stats).';



COMMENT ON COLUMN "public"."livrables"."projet_dav" IS 'Référence projet DaVinci ("A", "B"…) — utile pour les équipes qui partagent une suite Resolve par projet.';



COMMENT ON COLUMN "public"."livrables"."assignee_external" IS 'Nom libre pour assignee hors équipe (freelance non profile). Mutuellement exclusif avec assignee_profile_id côté UI mais pas en DB pour rester souple.';



COMMENT ON COLUMN "public"."livrables"."devis_lot_id" IS 'Lien Niveau 1 vers un lot de devis. Permet badge "Lié à N livrable(s)" sur DevisTab et compteurs contractuels (Niveau 3 plus tard).';



COMMENT ON COLUMN "public"."livrables"."hidden_in_musique" IS 'MUSIQUES MUS-6.7 — Si true, ce livrable n''apparaît pas dans la chaîne musique (vue Attribution, picker, dashboard widgets). Reste visible dans le module Livrables natif. Les liens proposition↔livrable existants sont préservés mais masqués des UI musique. Toggle réservé à canEdit(musiques).';



CREATE TABLE IF NOT EXISTS "public"."locations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "address" "text",
    "city" "text",
    "postal_code" "text",
    "country" "text",
    "latitude" numeric,
    "longitude" numeric,
    "notes" "text",
    "archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."locations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."logistique_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "show_overview" boolean DEFAULT true NOT NULL,
    "show_synthese" boolean DEFAULT true NOT NULL,
    "show_personnes" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."logistique_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."logistique_share_tokens" IS 'Tokens de partage public dédiés à la Logistique & VHR. Un par destinataire. Accès anonyme via RPC share_logistique_fetch SECURITY DEFINER.';



CREATE TABLE IF NOT EXISTS "public"."materiel_bdd" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "categorie_suggeree" "text",
    "sous_categorie_suggeree" "text",
    "description" "text",
    "tags" "text"[] DEFAULT '{}'::"text"[],
    "actif" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."materiel_bdd" OWNER TO "postgres";


COMMENT ON TABLE "public"."materiel_bdd" IS 'Catalogue matériel réutilisable par organisation. Indépendant de produits_bdd (qui est orienté devis/tarifs). Alimente l''autocomplete des items dans les listes matériel.';



CREATE TABLE IF NOT EXISTS "public"."matos_blocks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "version_id" "uuid" NOT NULL,
    "titre" "text" NOT NULL,
    "couleur" "text",
    "affichage" "text" DEFAULT 'liste'::"text" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "description" "text",
    CONSTRAINT "matos_blocks_affichage_check" CHECK (("affichage" = ANY (ARRAY['liste'::"text", 'config'::"text"])))
);

ALTER TABLE ONLY "public"."matos_blocks" REPLICA IDENTITY FULL;


ALTER TABLE "public"."matos_blocks" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_blocks" IS 'Bloc vertical dans une version (ex: "CAMÉRA", "CAM 1 — Plan large", "LUMIÈRE"). Le champ "affichage" bascule entre rendu tableau classique ou config caméra.';



COMMENT ON COLUMN "public"."matos_blocks"."couleur" IS 'Couleur hex optionnelle pour pastille de titre (non utilisée pour l''instant mais prévue pour cohérence visuelle).';



COMMENT ON COLUMN "public"."matos_blocks"."affichage" IS '"liste" (défaut) : tableau classique. "config" : rendu label:valeur épuré pour les configs caméra sur les lives.';



COMMENT ON COLUMN "public"."matos_blocks"."description" IS 'Description libre du bloc, rédigée manuellement (contexte, notes de prépa…). Toujours visible dans l''UI.';



CREATE TABLE IF NOT EXISTS "public"."matos_check_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "token" "text" NOT NULL,
    "version_id" "uuid" NOT NULL,
    "label" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "phase" "text" DEFAULT 'essais'::"text" NOT NULL,
    CONSTRAINT "matos_check_tokens_phase_check" CHECK (("phase" = ANY (ARRAY['essais'::"text", 'rendu'::"text"])))
);


ALTER TABLE "public"."matos_check_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_check_tokens" IS 'Tokens d''accès au mode chantier /check/:token. Lecture + écriture scopée à UNE version. Révocable et expirable. Accès anon via RPC functions SECURITY DEFINER.';



COMMENT ON COLUMN "public"."matos_check_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues.';



COMMENT ON COLUMN "public"."matos_check_tokens"."phase" IS 'MAT-13 : phase scope du token — essais (pre_check_*) OU rendu (post_check_*). Un token ne peut pas agir sur l''autre phase. Existant = ''essais'' (DEFAULT).';



CREATE TABLE IF NOT EXISTS "public"."matos_item_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "item_id" "uuid",
    "body" "text" NOT NULL,
    "author_id" "uuid",
    "author_name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "kind" "text" DEFAULT 'note'::"text" NOT NULL,
    "block_id" "uuid",
    CONSTRAINT "matos_item_comments_anchor_xor" CHECK ((("item_id" IS NOT NULL) <> ("block_id" IS NOT NULL))),
    CONSTRAINT "matos_item_comments_kind_check" CHECK (("kind" = ANY (ARRAY['probleme'::"text", 'note'::"text", 'rendu'::"text"])))
);


ALTER TABLE "public"."matos_item_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_item_comments" IS 'Thread append-only de commentaires par item matériel. author_id NULL si anon (token), author_name toujours renseigné.';



COMMENT ON COLUMN "public"."matos_item_comments"."kind" IS 'probleme = signalement loueur (apparait dans bilan PDF). note = commentaire interne équipe (NE sort PAS du cadre interne).';



COMMENT ON COLUMN "public"."matos_item_comments"."block_id" IS 'Ancrage bloc entier (remballe / pelicase). XOR avec item_id : exactement un des deux set.';



COMMENT ON CONSTRAINT "matos_item_comments_kind_check" ON "public"."matos_item_comments" IS 'MAT-13 : kind étendu avec ''rendu'' (commentaire signalé à la phase rendu : "câble perdu", "bouton cassé", ...). Distinct de ''probleme'' (signalement d''essais) et ''note'' (commentaire interne).';



CREATE TABLE IF NOT EXISTS "public"."matos_item_loueurs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "item_id" "uuid" NOT NULL,
    "loueur_id" "uuid" NOT NULL,
    "numero_reference" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE ONLY "public"."matos_item_loueurs" REPLICA IDENTITY FULL;


ALTER TABLE "public"."matos_item_loueurs" OWNER TO "postgres";


COMMENT ON COLUMN "public"."matos_item_loueurs"."numero_reference" IS 'Identifie une instance physique (ex: "2/3/6"). Optionnel.';



CREATE TABLE IF NOT EXISTS "public"."matos_item_photos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "version_id" "uuid" NOT NULL,
    "item_id" "uuid",
    "block_id" "uuid",
    "kind" "text" NOT NULL,
    "storage_path" "text" NOT NULL,
    "mime_type" "text",
    "size_bytes" bigint,
    "width" integer,
    "height" integer,
    "caption" "text",
    "uploaded_by" "uuid",
    "uploaded_by_name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "matos_item_photos_anchor_xor" CHECK ((((("item_id" IS NOT NULL))::integer + (("block_id" IS NOT NULL))::integer) = 1)),
    CONSTRAINT "matos_item_photos_kind_check" CHECK (("kind" = ANY (ARRAY['probleme'::"text", 'pack'::"text", 'retour'::"text"])))
);


ALTER TABLE "public"."matos_item_photos" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_item_photos" IS 'MAT-11 : photos prises pendant les essais. kind=probleme→photo d''un défaut (rayure, câble cassé) ancrée sur un item ; kind=pack→photo du contenu d''un pelicase ancrée sur un bloc. Ancrage XOR (exactement un de item_id/block_id non-NULL).';



COMMENT ON COLUMN "public"."matos_item_photos"."version_id" IS 'Dénormalisé depuis items.blocks.version_id (resp. blocks.version_id) pour que les RLS et le storage path (<version_id>/...) soient directs. Cohérence garantie par la logique RPC (on dérive toujours version_id du block).';



COMMENT ON COLUMN "public"."matos_item_photos"."storage_path" IS 'Chemin complet dans le bucket matos-item-photos. Format : <version_id>/<uuid>.<ext>. Unique pour éviter toute collision.';



COMMENT ON COLUMN "public"."matos_item_photos"."uploaded_by_name" IS 'Nom saisi par l''utilisateur (mode token) ou nom du profil (mode authed). Sert de base au matching "propriétaire" pour la modification/suppression en mode token (soft control, case-insensitive trim).';



COMMENT ON CONSTRAINT "matos_item_photos_kind_check" ON "public"."matos_item_photos" IS 'MAT-13 : kind étendu avec ''retour'' (photo d''un problème constaté au rendu loueur, après les essais).';



CREATE TABLE IF NOT EXISTS "public"."matos_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "block_id" "uuid" NOT NULL,
    "materiel_bdd_id" "uuid",
    "label" "text",
    "designation" "text" NOT NULL,
    "quantite" integer DEFAULT 1 NOT NULL,
    "remarques" "text",
    "flag" "text" DEFAULT 'ok'::"text" NOT NULL,
    "pre_check_at" timestamp with time zone,
    "pre_check_by" "uuid",
    "post_check_at" timestamp with time zone,
    "post_check_by" "uuid",
    "prod_check_at" timestamp with time zone,
    "prod_check_by" "uuid",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "added_during_check" boolean DEFAULT false NOT NULL,
    "added_by" "uuid",
    "added_by_name" "text",
    "added_at" timestamp with time zone,
    "pre_check_by_name" "text",
    "post_check_by_name" "text",
    "prod_check_by_name" "text",
    "removed_at" timestamp with time zone,
    "removed_by" "uuid",
    "removed_by_name" "text",
    "removed_reason" "text",
    CONSTRAINT "matos_items_flag_check" CHECK (("flag" = ANY (ARRAY['ok'::"text", 'attention'::"text", 'probleme'::"text"])))
);

ALTER TABLE ONLY "public"."matos_items" REPLICA IDENTITY FULL;


ALTER TABLE "public"."matos_items" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_items" IS 'Item polymorphe. Si label rempli → rendu "label : designation" (config). Si label vide → rendu classique. materiel_bdd_id est la clé d''agrégation du récap loueurs.';



COMMENT ON COLUMN "public"."matos_items"."materiel_bdd_id" IS 'Référence optionnelle vers le catalogue. Permet l''agrégation propre dans le récap loueurs (somme des quantités d''un même item sur toute la version). Fallback sur le texte "designation" si NULL.';



COMMENT ON COLUMN "public"."matos_items"."label" IS 'Optionnel. Rempli pour les blocs config caméra ("Boîtier", "Optique"...). Vide pour les listes matos classiques.';



COMMENT ON COLUMN "public"."matos_items"."flag" IS '3 états : ok (vert, défaut), attention (orange, à vérifier), probleme (rouge, bloquant).';



COMMENT ON COLUMN "public"."matos_items"."added_during_check" IS 'true = item ajouté en temps réel pendant les essais cams (mode chantier), affiché dans une section "Additifs" à part.';



COMMENT ON COLUMN "public"."matos_items"."pre_check_by_name" IS 'Nom de l''auteur du pre_check pour les sessions ANONYMES (accès par token). pre_check_by (uuid) reste utilisé pour les users auth.';



COMMENT ON COLUMN "public"."matos_items"."removed_at" IS 'Timestamp du retrait soft (on ne prend plus cet item). NULL = actif. L''item reste en base pour le bilan et l''exclusion de la liste rendu loueur.';



COMMENT ON COLUMN "public"."matos_items"."removed_reason" IS 'Raison optionnelle du retrait (ex. "défaut optique", "remplacé par autre cam"). Saisie libre, affichée dans le bilan.';



CREATE TABLE IF NOT EXISTS "public"."matos_list_templates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "titre" "text" NOT NULL,
    "data" "jsonb" DEFAULT '{"blocks": []}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."matos_list_templates" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_list_templates" IS 'Modèles de listes matériel réutilisables (org). Snapshot jsonb blocs+items, sans loueurs/checklists.';



CREATE TABLE IF NOT EXISTS "public"."matos_listes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "titre" "text" DEFAULT 'Liste principale'::"text" NOT NULL,
    "devis_lot_id" "uuid",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."matos_listes" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_listes" IS 'Listes matériel d''un projet (Scène A, Scène B, …). Chaque liste porte son propre fil de versions (matos_versions.matos_liste_id).';



CREATE TABLE IF NOT EXISTS "public"."matos_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "version_id" "uuid",
    "token" "text" NOT NULL,
    "label" "text",
    "config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL,
    "matos_liste_id" "uuid"
);


ALTER TABLE "public"."matos_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_share_tokens" IS 'Tokens de partage public matériel (MATOS-SHARE). Un par destinataire / scénario. Accès anonyme via RPC share_matos_fetch SECURITY DEFINER. version_id NULL = mode "active" (suit la version active courante du projet) ; renseigné = snapshot figé.';



COMMENT ON COLUMN "public"."matos_share_tokens"."version_id" IS 'NULL = mode active (suit la version active courante). Renseigné = snapshot figé sur cette version précise.';



COMMENT ON COLUMN "public"."matos_share_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues — jamais en clair côté serveur avant insertion.';



COMMENT ON COLUMN "public"."matos_share_tokens"."config" IS 'Toggles d''affichage : show_loueurs, show_quantites, show_remarques, show_flags, show_checklist, show_photos. Voir DEFAULT_SHARE_CONFIG dans lib/matosShare.js.';



COMMENT ON COLUMN "public"."matos_share_tokens"."matos_liste_id" IS 'Mode ''active'' (version_id NULL) : liste suivie. NULL = liste principale du projet.';



CREATE TABLE IF NOT EXISTS "public"."matos_version_attachments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "version_id" "uuid" NOT NULL,
    "filename" "text" NOT NULL,
    "storage_path" "text" NOT NULL,
    "size_bytes" bigint,
    "mime_type" "text",
    "uploaded_by" "uuid",
    "uploaded_by_name" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "title" "text"
);


ALTER TABLE "public"."matos_version_attachments" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_version_attachments" IS 'Documents attachés à une version matériel (devis loueur, fiches pack, BL). Fichiers dans bucket Storage matos-attachments.';



COMMENT ON COLUMN "public"."matos_version_attachments"."title" IS 'Libellé libre saisi par l''utilisateur lors de l''upload (ex. "Devis VDEF LoueurA"). Peut être NULL → fallback sur filename.';



CREATE TABLE IF NOT EXISTS "public"."matos_version_loueur_infos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "version_id" "uuid" NOT NULL,
    "loueur_id" "uuid" NOT NULL,
    "infos_logistique" "text" DEFAULT ''::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "rendu_feedback" "text" DEFAULT ''::"text" NOT NULL
);


ALTER TABLE "public"."matos_version_loueur_infos" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_version_loueur_infos" IS 'MAT-20 : texte libre d''infos logistique par couple (version, loueur). Rendu en tête des PDFs par loueur et du PDF global. Une ligne par couple max (UNIQUE).';



COMMENT ON COLUMN "public"."matos_version_loueur_infos"."infos_logistique" IS 'Texte libre multi-ligne. Ex: "Retrait mercredi 23/04 avant 10h chez TSF Jean Jaurès. Caution 20k€ CB. Contact: Jean-Pierre 06xx." Peut être vide (chaîne vide, pas NULL).';



COMMENT ON COLUMN "public"."matos_version_loueur_infos"."rendu_feedback" IS 'MAT-13G : texte libre de feedback spécifique à un couple (version, loueur), affiché en tête du bon de retour "un seul loueur" et dans la section loueur du ZIP. Peut être vide. Éditable par tous (token phase=rendu + authed can_edit_outil). Distinct d''`infos_logistique` qui sert aux PDFs essais (MAT-20).';



CREATE TABLE IF NOT EXISTS "public"."matos_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "numero" integer DEFAULT 1 NOT NULL,
    "label" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "archived_at" timestamp with time zone,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "closed_at" timestamp with time zone,
    "closed_by" "uuid",
    "closed_by_name" "text",
    "bilan_archive_path" "text",
    "rendu_closed_at" timestamp with time zone,
    "rendu_closed_by" "uuid",
    "rendu_closed_by_name" "text",
    "bon_retour_archive_path" "text",
    "rendu_feedback" "text" DEFAULT ''::"text" NOT NULL,
    "matos_liste_id" "uuid" NOT NULL
);

ALTER TABLE ONLY "public"."matos_versions" REPLICA IDENTITY FULL;


ALTER TABLE "public"."matos_versions" OWNER TO "postgres";


COMMENT ON TABLE "public"."matos_versions" IS 'Version globale du matériel projet (V1, V2...). Une seule active à la fois. Les autres archivées (archived_at != NULL), restaurables.';



COMMENT ON COLUMN "public"."matos_versions"."label" IS 'Libellé humain (ex: "V1 Matériel — plan initial"). Si NULL, le front affiche "V<numero> Matériel".';



COMMENT ON COLUMN "public"."matos_versions"."closed_at" IS 'Timestamp de la dernière clôture (re-clôturable : écrasement à chaque ré-archivage). NULL = version encore en cours d''essais.';



COMMENT ON COLUMN "public"."matos_versions"."bilan_archive_path" IS 'Storage path du ZIP bilan le plus récent (bucket matos-attachments, préfixe <version_id>/bilan/). Aligné avec une ligne dans matos_version_attachments.';



COMMENT ON COLUMN "public"."matos_versions"."rendu_closed_at" IS 'MAT-13 : timestamp de la dernière clôture rendu (re-clôturable : écrasement à chaque ré-archivage). NULL = phase rendu encore en cours / pas commencée.';



COMMENT ON COLUMN "public"."matos_versions"."bon_retour_archive_path" IS 'MAT-13 : Storage path du PDF bon de retour (bucket matos-attachments, préfixe <version_id>/bon-retour/). Aligné avec une ligne dans matos_version_attachments titrée "Bon de retour V{n}".';



COMMENT ON COLUMN "public"."matos_versions"."rendu_feedback" IS 'MAT-13G : texte libre de feedback global affiché en tête de la checklist retour et inséré dans le bon de retour PDF (global). Peut être vide. Éditable par tous (token phase=rendu + authed can_edit_outil).';



CREATE TABLE IF NOT EXISTS "public"."metier_template_permissions" (
    "template_id" "uuid" NOT NULL,
    "outil_key" "text" NOT NULL,
    "can_read" boolean DEFAULT false,
    "can_comment" boolean DEFAULT false,
    "can_edit" boolean DEFAULT false
);


ALTER TABLE "public"."metier_template_permissions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."metiers_template" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid",
    "key" "text" NOT NULL,
    "label" "text" NOT NULL,
    "description" "text",
    "icon" "text",
    "color" "text",
    "is_system" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "base_template_id" "uuid"
);


ALTER TABLE "public"."metiers_template" OWNER TO "postgres";


COMMENT ON COLUMN "public"."metiers_template"."base_template_id" IS 'Si renseigné, ce template est un override org d''un template système (ou la copie d''un autre). Sert à tracer l''origine et à dédupliquer côté UI.';



CREATE TABLE IF NOT EXISTS "public"."minimas_convention" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "poste" "text" NOT NULL,
    "type_oeuvre" "text" NOT NULL,
    "filiere" "text" DEFAULT ''::"text" NOT NULL,
    "niveau" "text" DEFAULT ''::"text" NOT NULL,
    "is_specialise" boolean DEFAULT false NOT NULL,
    "unite" "text" NOT NULL,
    "montant_brut" numeric(10,4) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "minimas_convention_type_oeuvre_check" CHECK (("type_oeuvre" = ANY (ARRAY['Fiction'::"text", 'Flux'::"text", 'Hors_fiction_flux'::"text"]))),
    CONSTRAINT "minimas_convention_unite_check" CHECK (("unite" = ANY (ARRAY['semaine_35h'::"text", 'semaine_39h'::"text", 'jour_7h'::"text", 'jour_8h'::"text"])))
);


ALTER TABLE "public"."minimas_convention" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."minimas_etsce" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "poste" "text" NOT NULL,
    "filiere" "text",
    "section" "text",
    "classification" "text",
    "categorie_a" boolean DEFAULT false NOT NULL,
    "categorie_b" boolean DEFAULT false NOT NULL,
    "note_categorie" "text",
    "salaire_mensuel_35h" numeric(10,2),
    "taux_horaire_cddu" numeric(10,2),
    "source" "text" DEFAULT 'Grilles de fonctions et salaires - Filière AV 2024 ETSCE'::"text" NOT NULL
);


ALTER TABLE "public"."minimas_etsce" OWNER TO "postgres";


COMMENT ON TABLE "public"."minimas_etsce" IS 'Grille de fonctions et salaires de la CCN 3252 (ETSCE), filière audiovisuelle. Donnée de référence publique, identique pour toutes les organisations.';



CREATE TABLE IF NOT EXISTS "public"."musique_autor_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."musique_autor_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."musique_autor_share_tokens" IS 'Tokens du portail RP autorisations musiques (MUS-7 A3). Lecture + écriture limitée sans compte.';



CREATE TABLE IF NOT EXISTS "public"."notifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "titre" "text" NOT NULL,
    "corps" "text",
    "deep_link" "text",
    "data" "jsonb",
    "lu" boolean DEFAULT false NOT NULL,
    "envoye_at" timestamp with time zone,
    "lu_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "link_web" "text",
    "project_id" "uuid"
);


ALTER TABLE "public"."notifications" OWNER TO "postgres";


COMMENT ON TABLE "public"."notifications" IS 'Log des notifications push (envoyées + reçues côté in-app).';



CREATE TABLE IF NOT EXISTS "public"."org_settings" (
    "org_id" "uuid" NOT NULL,
    "key" "text" NOT NULL,
    "value" "text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."org_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."organisations" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "legal_name" "text" NOT NULL,
    "siret" "text",
    "tva_number" "text",
    "address" "text",
    "email" "text",
    "phone" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "display_name" "text",
    "tagline" "text",
    "forme_juridique" "text",
    "capital_social" "text",
    "code_ape" "text",
    "ville_rcs" "text",
    "website_url" "text",
    "logo_url_clair" "text",
    "logo_url_sombre" "text",
    "signature_url" "text",
    "brand_color" "text" DEFAULT '#3b82f6'::"text",
    "pdf_field_visibility" "jsonb" DEFAULT '{"siren": true, "siret": true, "code_ape": true, "ville_rcs": true, "legal_name": true, "tva_number": true, "capital_social": true, "forme_juridique": true}'::"jsonb",
    "share_intro_text" "text",
    "logo_banner_url" "text",
    "pdf_devis_annulation_text" "text",
    "pdf_devis_reglement_text" "text",
    "pdf_devis_cgv_text" "text"
);


ALTER TABLE "public"."organisations" OWNER TO "postgres";


COMMENT ON COLUMN "public"."organisations"."legal_name" IS 'MT-PRE-1.A : Raison sociale légale complète (ex: CAPTIV SARL OMNI Films). Anciennement organisations.name.';



COMMENT ON COLUMN "public"."organisations"."display_name" IS 'MT-PRE-1.A : Nom commercial court affiché dans l''UI et les PDFs (≠ raison sociale légale).';



COMMENT ON COLUMN "public"."organisations"."tagline" IS 'MT-PRE-1.A : Slogan court (ex: Production audiovisuelle). Affiché en footer PDF et page partage client.';



COMMENT ON COLUMN "public"."organisations"."logo_url_clair" IS 'MT-PRE-1.A : URL du logo destiné aux fonds clairs (UI lightmode, PDFs blancs).';



COMMENT ON COLUMN "public"."organisations"."logo_url_sombre" IS 'MT-PRE-1.A : URL du logo destiné aux fonds sombres (UI darkmode, hero immersif).';



COMMENT ON COLUMN "public"."organisations"."brand_color" IS 'MT-PRE-1.A : Couleur de marque hex (ex: #3b82f6) utilisée comme accent UI et headers PDF.';



COMMENT ON COLUMN "public"."organisations"."pdf_field_visibility" IS 'MT-PRE-1.A : JSON des toggles visibilité de chaque champ légal dans le footer PDF. Clés : legal_name, forme_juridique, capital_social, siret, code_ape, tva_number, ville_rcs, siren.';



COMMENT ON COLUMN "public"."organisations"."logo_banner_url" IS 'MT-PRE-1.A : Logo horizontal (lockup) utilisé en en-tête de tous les PDFs (devis, facture, bilan…). Différent du logo_url_clair/sombre qui sont versions UI.';



COMMENT ON COLUMN "public"."organisations"."pdf_devis_annulation_text" IS 'MT-PRE-1.A : Texte du bloc "Annulation / report" en pied de devis (laisser vide pour masquer le bloc).';



COMMENT ON COLUMN "public"."organisations"."pdf_devis_reglement_text" IS 'MT-PRE-1.A : Texte du bloc "Modalités de règlement". Le pourcentage d''acompte et le montant calculé sont injectés dynamiquement par le PDF AVANT ce texte (à partir des données du devis).';



COMMENT ON COLUMN "public"."organisations"."pdf_devis_cgv_text" IS 'MT-PRE-1.A : Texte du bloc "CGV" en pied de devis (laisser vide pour masquer).';



CREATE TABLE IF NOT EXISTS "public"."outils_catalogue" (
    "key" "text" NOT NULL,
    "label" "text" NOT NULL,
    "description" "text",
    "icon" "text",
    "sort_order" integer DEFAULT 0,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."outils_catalogue" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."plan_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "key" "text" NOT NULL,
    "label" "text" NOT NULL,
    "color" "text" DEFAULT '#5c5c5c'::"text" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_default" boolean DEFAULT false NOT NULL,
    "is_archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."plan_categories" OWNER TO "postgres";


COMMENT ON TABLE "public"."plan_categories" IS 'Catégories de plans per-org. 10 catégories par défaut seedées à la création de l''org (is_default=true). L''admin org peut renommer, ajouter, archiver, réordonner. Le `key` reste stable pour permettre les renames de label sans casser les références (filters URL, intégrations futures).';



COMMENT ON COLUMN "public"."plan_categories"."key" IS 'Identifiant stable (ex: ''camera''). Auto-slugifié au create côté front. Unique par org.';



COMMENT ON COLUMN "public"."plan_categories"."is_default" IS 'true = catégorie seedée par Captiv. L''admin peut la modifier mais c''est un indicateur (utile pour réinitialiser un jour).';



CREATE TABLE IF NOT EXISTS "public"."plan_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "plan_id" "uuid" NOT NULL,
    "version_num" integer NOT NULL,
    "storage_path" "text" NOT NULL,
    "file_type" "text" NOT NULL,
    "file_size" bigint,
    "page_count" integer,
    "comment" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    CONSTRAINT "plan_versions_file_type_check" CHECK (("file_type" = ANY (ARRAY['pdf'::"text", 'png'::"text", 'jpg'::"text"])))
);


ALTER TABLE "public"."plan_versions" OWNER TO "postgres";


COMMENT ON TABLE "public"."plan_versions" IS 'Archive des versions précédentes d''un plan. Une row est créée à chaque remplacement de fichier sur un plan (EditPlanModal). La version courante reste dans plans (current_version), uniquement les anciennes sont ici.';



COMMENT ON COLUMN "public"."plan_versions"."comment" IS 'Note libre saisie par l''utilisateur lors de la mise à jour ("Ajout caméra HF", "Validé par DOP", …). Affichée dans le drawer "Versions précédentes" du PlanViewer.';



CREATE TABLE IF NOT EXISTS "public"."planning_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "phase_id" "uuid" NOT NULL,
    "titre" "text" NOT NULL,
    "description" "text",
    "date_echeance" "date",
    "responsable_id" "uuid",
    "statut" "text" DEFAULT 'a_faire'::"text",
    "ordre" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "planning_items_statut_check" CHECK (("statut" = ANY (ARRAY['a_faire'::"text", 'en_cours'::"text", 'termine'::"text", 'bloque'::"text"])))
);


ALTER TABLE "public"."planning_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."planning_phases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "label" "text",
    "couleur" "text",
    "date_debut" "date",
    "date_fin" "date",
    "statut" "text" DEFAULT 'a_faire'::"text",
    "ordre" integer DEFAULT 0,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "planning_phases_statut_check" CHECK (("statut" = ANY (ARRAY['a_faire'::"text", 'en_cours'::"text", 'termine'::"text", 'bloque'::"text"]))),
    CONSTRAINT "planning_phases_type_check" CHECK (("type" = ANY (ARRAY['brief'::"text", 'pre_production'::"text", 'tournage'::"text", 'montage'::"text", 'etalonnage'::"text", 'mixage'::"text", 'motion_design'::"text", 'validation_client'::"text", 'livraison'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."planning_phases" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."planning_views" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "project_id" "uuid",
    "name" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "config" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "icon" "text",
    "color" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_default" boolean DEFAULT false NOT NULL,
    "is_shared" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "planning_views_kind_check" CHECK (("kind" = ANY (ARRAY['calendar_month'::"text", 'calendar_week'::"text", 'calendar_day'::"text", 'timeline'::"text", 'table'::"text", 'kanban'::"text", 'swimlanes'::"text"])))
);


ALTER TABLE "public"."planning_views" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."plans" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "category_id" "uuid",
    "name" "text" NOT NULL,
    "description" "text",
    "tags" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "storage_path" "text" NOT NULL,
    "file_type" "text" NOT NULL,
    "file_size" bigint,
    "page_count" integer,
    "current_version" integer DEFAULT 1 NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "applicable_dates" "date"[] DEFAULT '{}'::"date"[] NOT NULL,
    "thumbnail_path" "text",
    CONSTRAINT "plans_file_type_check" CHECK (("file_type" = ANY (ARRAY['pdf'::"text", 'png'::"text", 'jpg'::"text"])))
);


ALTER TABLE "public"."plans" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans" IS 'PLANS V1 : un plan technique d''un projet (PDF ou image). category_id obligatoire au front mais nullable en DB pour permettre le SET NULL si la catégorie est hard-deleted (en pratique on archive seulement). current_version indique la version actuelle ; les anciennes sont dans plan_versions.';



COMMENT ON COLUMN "public"."plans"."storage_path" IS 'Chemin relatif dans le bucket Storage `plans`. Format : <project_id>/<plan_id>/<filename>. Le front demande une signed URL à la volée (createSignedUrl, validity ~10min) pour la consultation.';



COMMENT ON COLUMN "public"."plans"."current_version" IS 'Numéro de la version courante (1 au create, +1 à chaque remplacement). Les versions précédentes sont dans plan_versions.';



COMMENT ON COLUMN "public"."plans"."applicable_dates" IS 'Jours de tournage / prépa auxquels le plan s''applique. Vide ou NULL = tous les jours (défaut). Non-vide = uniquement ces dates. Permet le multi-jour non contigu (ex: J1 + J3).';



COMMENT ON COLUMN "public"."plans"."thumbnail_path" IS 'Chemin Storage du thumbnail JPG (page 1 du PDF rendue côté front via PDF.js, ou version compressée d''une image). Format : <project_id>/<plan_id>/_thumb.jpg. NULL si pas encore généré (rétrocompatible).';



CREATE TABLE IF NOT EXISTS "public"."plans_canvas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "titre" "text" NOT NULL,
    "description" "text",
    "category_id" "uuid",
    "fond_id" "uuid",
    "ydoc_state" "text",
    "snapshot_svg" "text",
    "echelle_ratio" numeric,
    "version_current" integer DEFAULT 1 NOT NULL,
    "statut" "text" DEFAULT 'brouillon'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "cartouche" "jsonb",
    CONSTRAINT "plans_canvas_statut_check" CHECK (("statut" = ANY (ARRAY['brouillon'::"text", 'partage_client'::"text", 'valide'::"text", 'archive'::"text"])))
);


ALTER TABLE "public"."plans_canvas" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_canvas" IS 'Plans techniques ÉDITABLES (canvas tldraw collaboratif). Distinct de plans (fichiers importés, qui servent de fonds via fond_id). Cf. docs/CHANTIER_PLANS.md.';



COMMENT ON COLUMN "public"."plans_canvas"."fond_id" IS 'Fichier de la bibliothèque de fonds (table plans) utilisé comme background du canvas. NULL = canvas vierge.';



COMMENT ON COLUMN "public"."plans_canvas"."ydoc_state" IS 'État Yjs du document (Y.encodeStateAsUpdate) encodé base64. Écrasé par l''autosave (~2s après la dernière modif). Les snapshots figés sont dans plans_canvas_versions.';



COMMENT ON COLUMN "public"."plans_canvas"."snapshot_svg" IS 'SVG rendu du plan pour la preview miniature de la liste (Phase 2 : généré au save).';



COMMENT ON COLUMN "public"."plans_canvas"."echelle_ratio" IS 'Échelle du plan : 1 unité canvas = X mètres (Phase 4 : cotations, surfaces).';



COMMENT ON COLUMN "public"."plans_canvas"."statut" IS 'brouillon → partage_client (un token client actif) → valide (validé par le client). archive = soft delete.';



COMMENT ON COLUMN "public"."plans_canvas"."cartouche" IS 'Config du cartouche PDF (bande bas : logos, projet, personnes, échelle graphique). Cf. lib/plansCanvasCartouche.js.';



CREATE TABLE IF NOT EXISTS "public"."plans_canvas_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "canvas_id" "uuid" NOT NULL,
    "parent_id" "uuid",
    "anchor_x" numeric,
    "anchor_y" numeric,
    "body" "text" NOT NULL,
    "author_type" "text" NOT NULL,
    "author_user_id" "uuid",
    "author_client_name" "text",
    "resolved" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "internal" boolean DEFAULT false NOT NULL,
    CONSTRAINT "plans_canvas_comments_author_type_check" CHECK (("author_type" = ANY (ARRAY['user'::"text", 'client'::"text"])))
);


ALTER TABLE "public"."plans_canvas_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_canvas_comments" IS 'Commentaires ancrés sur un plan éditable. anchor_x/y = coordonnées PAGE tldraw (null pour les réponses de thread via parent_id). author_type client = posté via token de partage (edge function).';



COMMENT ON COLUMN "public"."plans_canvas_comments"."internal" IS 'Commentaire interne équipe : exclu des réponses de l''edge function plans-public (invisible des liens de partage).';



CREATE TABLE IF NOT EXISTS "public"."plans_canvas_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "canvas_id" "uuid" NOT NULL,
    "token" "text" DEFAULT "replace"((("gen_random_uuid"())::"text" || ("gen_random_uuid"())::"text"), '-'::"text", ''::"text") NOT NULL,
    "permissions" "text" DEFAULT 'comment'::"text" NOT NULL,
    "expires_at" timestamp with time zone,
    "revoked_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL,
    "last_viewed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "label" "text",
    "mode" "text" DEFAULT 'live'::"text" NOT NULL,
    CONSTRAINT "plans_canvas_share_tokens_mode_check" CHECK (("mode" = ANY (ARRAY['live'::"text", 'frozen'::"text"]))),
    CONSTRAINT "plans_canvas_share_tokens_permissions_check" CHECK (("permissions" = ANY (ARRAY['view'::"text", 'comment'::"text"])))
);


ALTER TABLE "public"."plans_canvas_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_canvas_share_tokens" IS 'Liens de partage client d''un plan éditable. Résolus par l''edge function plans-public (service role). revoked_at ≠ null = lien désactivé.';



COMMENT ON COLUMN "public"."plans_canvas_share_tokens"."label" IS 'Libellé interne du lien (destinataire), jamais montré au destinataire.';



COMMENT ON COLUMN "public"."plans_canvas_share_tokens"."mode" IS 'live = plan en cours ; frozen = dernière version figée (plans_canvas_versions).';



CREATE TABLE IF NOT EXISTS "public"."plans_canvas_versions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "canvas_id" "uuid" NOT NULL,
    "version" integer NOT NULL,
    "ydoc_state" "text",
    "snapshot_svg" "text",
    "commentaire" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."plans_canvas_versions" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_canvas_versions" IS 'Snapshots figés d''un plan éditable ("Créer une version"). La version courante vit dans plans_canvas (ydoc_state + version_current) ; ici uniquement les états figés manuellement.';



COMMENT ON COLUMN "public"."plans_canvas_versions"."commentaire" IS 'Note libre au moment du figeage ("Envoyé au client", "Config validée DOP", …).';



CREATE TABLE IF NOT EXISTS "public"."plans_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "scope" "text" DEFAULT 'all'::"text" NOT NULL,
    "selected_plan_ids" "uuid"[] DEFAULT ARRAY[]::"uuid"[] NOT NULL,
    "show_versions" boolean DEFAULT false NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "last_accessed_at" timestamp with time zone,
    "view_count" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "plans_share_tokens_scope_check" CHECK (("scope" = ANY (ARRAY['all'::"text", 'selection'::"text"])))
);


ALTER TABLE "public"."plans_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."plans_share_tokens" IS 'Tokens de partage public plans (PLANS-SHARE). Un token par destinataire / scénario. Accès anonyme via RPC share_plans_fetch SECURITY DEFINER. scope all = tous les plans non archivés ; selection = liste explicite.';



COMMENT ON COLUMN "public"."plans_share_tokens"."token" IS 'Secret opaque (~32 chars base64url). Généré côté client via crypto.getRandomValues — jamais en clair côté serveur avant insertion.';



COMMENT ON COLUMN "public"."plans_share_tokens"."scope" IS 'all = tous les plans non archivés du projet (suit l''évolution) ; selection = uniquement les plans dans selected_plan_ids.';



COMMENT ON COLUMN "public"."plans_share_tokens"."show_versions" IS 'Si true, la RPC expose aussi les versions historiques (V1, V2…) ; si false, seule la version courante est lisible.';



CREATE TABLE IF NOT EXISTS "public"."produits_bdd" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "ref" "text",
    "categorie" "text",
    "produit" "text" NOT NULL,
    "description" "text",
    "regime" "text" DEFAULT 'Prestation facturée'::"text",
    "unite" "text" DEFAULT 'F'::"text",
    "tarif_defaut" numeric,
    "grille_cc_j" numeric,
    "notes" "text",
    "actif" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."produits_bdd" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "org_id" "uuid",
    "full_name" "text",
    "role" "text" DEFAULT 'coordinateur'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "nom" "text",
    "prenom" "text",
    "email" "text",
    "phone" "text",
    "avatar_url" "text",
    "actif" boolean DEFAULT true,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "profiles_role_check" CHECK (("role" = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text", 'prestataire'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_access" (
    "user_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "metier_template_id" "uuid",
    "role_label" "text",
    "note" "text",
    "added_at" timestamp with time zone DEFAULT "now"(),
    "added_by" "uuid"
);


ALTER TABLE "public"."project_access" OWNER TO "postgres";


COMMENT ON TABLE "public"."project_access" IS 'Chantier 3B : attache un user (profiles) \u00e0 un projet. Porte le template m\u00e9tier utilis\u00e9 sur CE projet pour les prestataires.';



CREATE TABLE IF NOT EXISTS "public"."project_access_permissions" (
    "user_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "outil_key" "text" NOT NULL,
    "can_read" boolean,
    "can_comment" boolean,
    "can_edit" boolean,
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."project_access_permissions" OWNER TO "postgres";


COMMENT ON TABLE "public"."project_access_permissions" IS 'Chantier 3B : overrides par outil sur un (user, projet). NULL = h\u00e9riter du template.';



CREATE TABLE IF NOT EXISTS "public"."project_share_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "label" "text",
    "enabled_pages" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "page_configs" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "view_counts" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "last_accessed_at" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "password_hash" "text",
    "password_hint" "text",
    "hub_notice" "text"
);


ALTER TABLE "public"."project_share_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."project_share_tokens" IS 'Tokens de partage public "portail projet" (multi-pages). Un par destinataire / scénario. Accès anonyme via RPCs share_projet_*_fetch SECURITY DEFINER.';



COMMENT ON COLUMN "public"."project_share_tokens"."enabled_pages" IS 'Array jsonb des pages activées (ex: ["equipe","livrables"]). Ordre = ordre d''affichage du hub.';



COMMENT ON COLUMN "public"."project_share_tokens"."page_configs" IS 'Config par page. Mêmes shapes que les share_tokens dédiés (equipe_share_tokens, livrable_share_tokens). Voir doc dans les RPCs share_projet_<page>_fetch.';



COMMENT ON COLUMN "public"."project_share_tokens"."view_counts" IS 'Compteurs jsonb par page (incl. clé _hub). Bumpé à chaque RPC share_projet_*_fetch.';



COMMENT ON COLUMN "public"."project_share_tokens"."password_hash" IS 'Hash bcrypt du mot de passe (pgcrypto crypt + gen_salt(''bf'')). NULL = portail public, pas de gate.';



COMMENT ON COLUMN "public"."project_share_tokens"."password_hint" IS 'Indice optionnel affiché sur le password gate ("Code projet", "Demande à Paul"…). Pas un secret — visible avant authentification.';



COMMENT ON COLUMN "public"."project_share_tokens"."hub_notice" IS 'Note libre (markdown léger) affichée en haut du hub portail /share/projet/:token. Ex : dress code, consignes story, contacts urgents. NULL = pas de note affichée.';



CREATE TABLE IF NOT EXISTS "public"."projects" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "client_id" "uuid",
    "title" "text" NOT NULL,
    "description" "text",
    "status" "text" DEFAULT 'en_cours'::"text",
    "date_debut" "date",
    "date_fin" "date",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "ref_projet" "text",
    "date_devis" "date",
    "bon_commande" "text",
    "agence" "text",
    "realisateur" "text",
    "note_prod" "text",
    "livrables" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "livrables_json" "jsonb" DEFAULT '[]'::"jsonb",
    "drive_url" "text",
    "chef_projet_id" "uuid",
    "cloture_notes" "text",
    "cover_url" "text",
    "archived_at" timestamp with time zone,
    "types_projet" "text"[],
    "lieu_text" "text",
    "lat" numeric(9,6),
    "lon" numeric(9,6),
    "geocoded_at" timestamp with time zone,
    "creneau_types" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    CONSTRAINT "projects_lat_range" CHECK ((("lat" IS NULL) OR (("lat" >= ('-90'::integer)::numeric) AND ("lat" <= (90)::numeric)))),
    CONSTRAINT "projects_lon_range" CHECK ((("lon" IS NULL) OR (("lon" >= ('-180'::integer)::numeric) AND ("lon" <= (180)::numeric)))),
    CONSTRAINT "projects_status_check" CHECK (("status" = ANY (ARRAY['prospect'::"text", 'en_cours'::"text", 'termine'::"text", 'archive'::"text", 'annule'::"text"])))
);


ALTER TABLE "public"."projects" OWNER TO "postgres";


COMMENT ON COLUMN "public"."projects"."lieu_text" IS 'Lieu/adresse du projet (saisie libre). Utilisé pour le géocodage Nominatim et le calcul du golden hour dans le déroulé festival.';



COMMENT ON COLUMN "public"."projects"."lat" IS 'Latitude WGS84 (cache du géocodage de lieu_text via Nominatim). NULL = pas géocodé.';



COMMENT ON COLUMN "public"."projects"."lon" IS 'Longitude WGS84 (cache du géocodage de lieu_text via Nominatim). NULL = pas géocodé.';



COMMENT ON COLUMN "public"."projects"."geocoded_at" IS 'Timestamp du dernier géocodage réussi. Permet d''invalider le cache si lieu_text est modifié.';



COMMENT ON COLUMN "public"."projects"."creneau_types" IS 'Types de créneaux personnalisés du projet (Sprint Festival types V2). Array d''objets {key, libelle, couleur, sort_order}. Limit 20 côté front. Mergeable avec le set core dans lib/creneauTypes.js.';



CREATE TABLE IF NOT EXISTS "public"."projet_artistes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "nom_normalise" "text" NOT NULL,
    "jour" "text",
    "scene" "text",
    "headliner" boolean DEFAULT false NOT NULL,
    "source" "text" NOT NULL,
    "spotify_artist_id" "text",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    CONSTRAINT "projet_artistes_source_check" CHECK (("source" = ANY (ARRAY['affiche'::"text", 'grille'::"text", 'manuel'::"text"])))
);

ALTER TABLE ONLY "public"."projet_artistes" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_artistes" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_artistes" IS 'MUSIQUES MVP1 — Annuaire artistes du projet, partagé entre Déroulé et Musiques. Alimenté par import affiche IA (source=''affiche''), import grille IA (source=''grille''), ou saisie manuelle (source=''manuel''). Matching de doublon via nom_normalise + UNIQUE.';



COMMENT ON COLUMN "public"."projet_artistes"."nom_normalise" IS 'Nom normalisé pour matching flou. Calcul côté JS (lib/projetArtistes.js : NFD → lowercase → retire accents/ponctuation). Sert à dédupliquer et à matcher au picker (artistes proposés vs déjà saisis).';



CREATE TABLE IF NOT EXISTS "public"."projet_contenu_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "contenu_id" "uuid" NOT NULL,
    "kind" "text" DEFAULT 'comment'::"text" NOT NULL,
    "body" "text" NOT NULL,
    "author_id" "uuid",
    "author_name" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_contenu_events_kind_check" CHECK (("kind" = ANY (ARRAY['comment'::"text", 'statut'::"text"])))
);


ALTER TABLE "public"."projet_contenu_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_contenu_refs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "valeur" "text" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_contenu_refs_kind_check" CHECK (("kind" = ANY (ARRAY['espace'::"text", 'photographe'::"text", 'suivi'::"text"])))
);


ALTER TABLE "public"."projet_contenu_refs" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_contenu_refs" IS 'Listes déroulantes du module Contenus (espaces, photographes, suivi). Alimentées à la volée depuis les champs de saisie.';



CREATE TABLE IF NOT EXISTS "public"."projet_contenus" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "type" "text" DEFAULT 'photo'::"text" NOT NULL,
    "artiste_id" "uuid",
    "artiste_text" "text",
    "espace" "text",
    "date_contenu" "date",
    "photographe" "text",
    "drive_url" "text",
    "suivi_par" "text",
    "statut" "text" DEFAULT 'en_attente'::"text" NOT NULL,
    "decide_at" timestamp with time zone,
    "deleted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by_name" "text",
    "updated_by" "uuid",
    "updated_by_name" "text",
    CONSTRAINT "projet_contenus_statut_check" CHECK (("statut" = ANY (ARRAY['non_shoote'::"text", 'en_attente'::"text", 'valide'::"text", 'a_revoir'::"text", 'refuse'::"text"]))),
    CONSTRAINT "projet_contenus_type_check" CHECK (("type" = ANY (ARRAY['photo'::"text", 'video'::"text"])))
);


ALTER TABLE "public"."projet_contenus" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_contenus" IS 'Photos / vidéos soumises à validation presse. Alimenté en interne et via un lien de partage protégé par mot de passe (CONTENUS V1).';



COMMENT ON COLUMN "public"."projet_contenus"."artiste_text" IS 'Libellé libre du sujet (moment sans artiste). Prioritaire sur artiste_id à l''affichage.';



COMMENT ON COLUMN "public"."projet_contenus"."espace" IS 'Lieu de captation : scène, mais aussi camping, village, site concert…';



CREATE TABLE IF NOT EXISTS "public"."projet_deroule_creneau_membres" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "creneau_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "role" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."projet_deroule_creneau_membres" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_deroule_creneaux" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "deroule_id" "uuid" NOT NULL,
    "lane_id" "uuid",
    "multi_lane" boolean DEFAULT false NOT NULL,
    "titre" "text" NOT NULL,
    "description" "text",
    "type" "text" DEFAULT 'autre'::"text" NOT NULL,
    "couleur" "text",
    "lieu_text" "text",
    "lieu_id" "uuid",
    "statut" "text" DEFAULT 'planifie'::"text" NOT NULL,
    "notes" "jsonb",
    "sort_order" integer,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "heure_debut_min" integer NOT NULL,
    "heure_fin_min" integer NOT NULL,
    "notes_ydoc" "bytea",
    "source_creneau_id" "uuid",
    "source_anchor" "jsonb",
    "alerte_text" "text",
    "alerte_niveau" "text",
    "artiste_id" "uuid",
    "lane_ids" "uuid"[],
    CONSTRAINT "projet_deroule_creneaux_alerte_niveau_check" CHECK ((("alerte_niveau" IS NULL) OR ("alerte_niveau" = ANY (ARRAY['info'::"text", 'important'::"text"])))),
    CONSTRAINT "projet_deroule_creneaux_alerte_pair" CHECK (((("alerte_text" IS NULL) AND ("alerte_niveau" IS NULL)) OR (("alerte_text" IS NOT NULL) AND ("alerte_niveau" IS NOT NULL)))),
    CONSTRAINT "projet_deroule_creneaux_horaires_check" CHECK ((("heure_debut_min" >= 0) AND ("heure_debut_min" < 1680) AND ("heure_fin_min" > "heure_debut_min") AND ("heure_fin_min" <= 1680))),
    CONSTRAINT "projet_deroule_creneaux_lane_consistency_check" CHECK (((("multi_lane" = false) AND ("lane_id" IS NOT NULL)) OR (("multi_lane" = true) AND ("lane_id" IS NULL)))),
    CONSTRAINT "projet_deroule_creneaux_no_self_source" CHECK ((("source_creneau_id" IS NULL) OR ("source_creneau_id" <> "id"))),
    CONSTRAINT "projet_deroule_creneaux_statut_check" CHECK (("statut" = ANY (ARRAY['planifie'::"text", 'en_cours'::"text", 'fait'::"text", 'annule'::"text"])))
);


ALTER TABLE "public"."projet_deroule_creneaux" OWNER TO "postgres";


COMMENT ON COLUMN "public"."projet_deroule_creneaux"."type" IS 'Type sémantique du créneau. Détermine l''icône et la couleur par défaut côté UI. Valeurs : install, repas, prise, pause, transport, brief, live, autre, indispo (sommeil/repos cadreur FEST-5.2).';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."lieu_id" IS 'FK vers projet_lieu_pois : lieu précis de l''événement sur la carte (placé via le sélecteur "Lieu sur la carte" de l''éditeur de créneau). Prioritaire pour le "Y aller" mobile. NULL = pas de lieu précis (on retombe sur les liens POI→lane/jour ou le match par nom).';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."notes" IS 'Notes riches Tiptap stockées en JSON ProseMirror. Format natif Y.js pour collab temps réel.';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."notes_ydoc" IS 'État Y.Doc sérialisé (binaire). Permet la reconnexion rapide multi-clients sans rejouer l''historique broadcast Realtime.';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."source_creneau_id" IS 'Soft-link FEST-2 : créneau "source" dont certains champs sont synchronisés vers ce créneau. ON DELETE SET NULL.';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."source_anchor" IS 'Décrit quels champs sont synchronisés depuis source_creneau_id. Forme : {"fields": ["titre","notes","lieu_text","duree_min","cadreurs"]}.';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."alerte_text" IS 'Texte court d''alerte / point d''attention (FEST-5.4). NULL = pas d''alerte. Ex: "Show décalé !", "3 premiers titres seulement".';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."alerte_niveau" IS 'Niveau d''alerte (FEST-5.4). NULL si pas d''alerte. info = bleu (info utile), important = orange (attention requise).';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."artiste_id" IS 'MUSIQUES MVP1 — Lien optionnel vers projet_artistes (annuaire unifié). NULL = créneau libre (texte dans titre). NON NULL = lien matérialisé vers l''annuaire pour cross-référencer avec les propositions Musiques.';



COMMENT ON COLUMN "public"."projet_deroule_creneaux"."lane_ids" IS 'Multi-colonnes : liste des lanes assignées (2+). NULL = mono-lane (lane_id) ou multi_lane. lane_id reste l''ancre.';



CREATE TABLE IF NOT EXISTS "public"."projet_deroule_lanes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "deroule_id" "uuid" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "libelle" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "type" "text" DEFAULT 'equipe'::"text" NOT NULL,
    "membre_id" "uuid",
    "couleur" "text",
    CONSTRAINT "projet_deroule_lanes_membre_consistency_check" CHECK (((("type" = 'personne'::"text") AND ("membre_id" IS NOT NULL)) OR (("type" <> 'personne'::"text") AND ("membre_id" IS NULL)))),
    CONSTRAINT "projet_deroule_lanes_sort_order_check" CHECK (("sort_order" >= 0)),
    CONSTRAINT "projet_deroule_lanes_type_check" CHECK (("type" = ANY (ARRAY['global'::"text", 'equipe'::"text", 'lieu'::"text", 'personne'::"text"])))
);


ALTER TABLE "public"."projet_deroule_lanes" OWNER TO "postgres";


COMMENT ON COLUMN "public"."projet_deroule_lanes"."type" IS 'Type de lane : global (transverse), equipe (parallèle générique), lieu (scène / salle / plateau), personne (cadreur nominatif). Festival : utilise lieu + personne. Live : utilise equipe + global.';



COMMENT ON COLUMN "public"."projet_deroule_lanes"."membre_id" IS 'Lien direct vers projet_membres si type=personne. Permet la vue Cadreur native et le calcul de charge / conflits. ON DELETE SET NULL : si le membre est retiré du projet, la lane reste mais perd sa référence — l''admin pourra la réassigner ou supprimer.';



COMMENT ON COLUMN "public"."projet_deroule_lanes"."couleur" IS 'Code couleur hex sans # (ex: "378ADD"). Hérité par les créneaux qui n''ont pas de couleur propre. Pour type=personne : couleur perso du cadreur. NULL = couleur dérivée du type par défaut côté front.';



CREATE TABLE IF NOT EXISTS "public"."projet_deroules" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "date_jour" "date" NOT NULL,
    "titre" "text",
    "granularite_min" integer DEFAULT 5 NOT NULL,
    "display_step_min" integer DEFAULT 15 NOT NULL,
    "statut" "text" DEFAULT 'planifie'::"text" NOT NULL,
    "notes" "text",
    "revision" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "heure_debut_min" integer DEFAULT 0 NOT NULL,
    "heure_fin_min" integer DEFAULT 1439 NOT NULL,
    CONSTRAINT "projet_deroules_display_step_min_check" CHECK (("display_step_min" = ANY (ARRAY[5, 10, 15, 30, 60]))),
    CONSTRAINT "projet_deroules_granularite_min_check" CHECK (("granularite_min" = ANY (ARRAY[1, 5, 10, 15, 30]))),
    CONSTRAINT "projet_deroules_heures_check" CHECK ((("heure_debut_min" >= 0) AND ("heure_debut_min" < 1440) AND ("heure_fin_min" > "heure_debut_min") AND ("heure_fin_min" <= 1680))),
    CONSTRAINT "projet_deroules_statut_check" CHECK (("statut" = ANY (ARRAY['planifie'::"text", 'valide'::"text", 'verrouille'::"text"])))
);


ALTER TABLE "public"."projet_deroules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_lieu_maps" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "name" "text" DEFAULT 'Carte du site'::"text" NOT NULL,
    "base_layer" "text" DEFAULT 'satellite'::"text" NOT NULL,
    "center_lng" double precision,
    "center_lat" double precision,
    "zoom" double precision DEFAULT 15,
    "default_opacity" double precision DEFAULT 0.7 NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    CONSTRAINT "projet_lieu_maps_base_layer_check" CHECK (("base_layer" = ANY (ARRAY['satellite'::"text", 'streets'::"text", 'plan'::"text"]))),
    CONSTRAINT "projet_lieu_maps_default_opacity_check" CHECK ((("default_opacity" >= (0)::double precision) AND ("default_opacity" <= (1)::double precision)))
);


ALTER TABLE "public"."projet_lieu_maps" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_lieu_maps" IS 'LIEU V1 : une carte interactive d''un projet. center/zoom = vue par défaut au chargement. base_layer = fond affiché (satellite Esri par défaut). default_opacity = opacité initiale des overlays plan.';



CREATE TABLE IF NOT EXISTS "public"."projet_lieu_overlays" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "map_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "plan_id" "uuid",
    "corners" "jsonb" NOT NULL,
    "rotation_deg" double precision DEFAULT 0 NOT NULL,
    "opacity" double precision DEFAULT 0.7 NOT NULL,
    "z" integer DEFAULT 0 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    CONSTRAINT "projet_lieu_overlays_opacity_check" CHECK ((("opacity" >= (0)::double precision) AND ("opacity" <= (1)::double precision)))
);


ALTER TABLE "public"."projet_lieu_overlays" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_lieu_overlays" IS 'Un plan raster (table plans) calé sur une carte. corners = 4 coins lng/lat (ordre TL,TR,BR,BL) consommés directement par une image source MapLibre. opacity = réglage par overlay (le slider mobile/web part de là).';



COMMENT ON COLUMN "public"."projet_lieu_overlays"."corners" IS 'JSONB array de 4 objets {lng,lat} dans l''ordre haut-gauche, haut-droit, bas-droit, bas-gauche. Correspond aux coordinates d''une image source MapLibre GL.';



CREATE TABLE IF NOT EXISTS "public"."projet_lieu_pois" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "map_id" "uuid" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "kind" "text" DEFAULT 'point'::"text" NOT NULL,
    "label" "text" DEFAULT ''::"text" NOT NULL,
    "color" "text" DEFAULT '#4d9fff'::"text" NOT NULL,
    "icon" "text",
    "geom" "jsonb" NOT NULL,
    "notes" "text",
    "deroule_id" "uuid",
    "lane_id" "uuid",
    "creneau_id" "uuid",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    CONSTRAINT "projet_lieu_pois_kind_check" CHECK (("kind" = ANY (ARRAY['point'::"text", 'zone'::"text", 'line'::"text"])))
);


ALTER TABLE "public"."projet_lieu_pois" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_lieu_pois" IS 'POIs de la carte : point (rdv, régie, entrée…), zone (polygone) ou ligne (barriérage, accès). geom = GeoJSON Geometry. deroule_id/lane_id/creneau_id = liens optionnels vers le déroulé pour le "Y aller" mobile.';



CREATE TABLE IF NOT EXISTS "public"."projet_livrable_config" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "client_nom" "text",
    "client_logo_url" "text",
    "producteur_postprod" "text",
    "tournage_label" "text",
    "version_numero" integer DEFAULT 1 NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid"
);


ALTER TABLE "public"."projet_livrable_config" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_livrable_config" IS 'En-tête de l''outil Livrables, 1-1 avec project. Reproduit le haut de page des templates Excel (client, logo, producteur post-prod, période de tournage, version du planning).';



COMMENT ON COLUMN "public"."projet_livrable_config"."tournage_label" IS 'Période de tournage en texte libre, ex "21-24 août 2025", "Du 5/9 au 12/9 + 18/9", "/" si non concerné. Pas de date structurée car format hétérogène.';



COMMENT ON COLUMN "public"."projet_livrable_config"."version_numero" IS 'Numéro de la version du planning post-prod lui-même (V1, V2 après refonte client). Différent du version_label des livrables.';



CREATE TABLE IF NOT EXISTS "public"."projet_logistique_docs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "parent_type" "text" NOT NULL,
    "parent_id" "uuid" NOT NULL,
    "filename" "text" NOT NULL,
    "storage_path" "text" NOT NULL,
    "size_bytes" bigint,
    "mime_type" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "label" "text",
    CONSTRAINT "projet_logistique_docs_parent_type_check" CHECK (("parent_type" = ANY (ARRAY['trajet'::"text", 'hebergement'::"text"])))
);


ALTER TABLE "public"."projet_logistique_docs" OWNER TO "postgres";


COMMENT ON COLUMN "public"."projet_logistique_docs"."label" IS 'Libellé lisible affiché à la place du nom de fichier (ex. « Billet aller »). NULL = libellé déduit côté UI.';



CREATE TABLE IF NOT EXISTS "public"."projet_logistique_hebergement_membres" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "hebergement_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "chambre" "text",
    "pdj" boolean DEFAULT false NOT NULL,
    "checkin_override" "date",
    "checkout_override" "date",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."projet_logistique_hebergement_membres" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_logistique_hebergements" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "type" "text",
    "adresse" "text",
    "notes" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."projet_logistique_hebergements" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_logistique_nuits" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "date_nuit" "date" NOT NULL,
    "hebergement_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."projet_logistique_nuits" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_logistique_repas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "date_repas" "date" NOT NULL,
    "service" "text" NOT NULL,
    "statut" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_logistique_repas_service_check" CHECK (("service" = ANY (ARRAY['midi'::"text", 'soir'::"text"]))),
    CONSTRAINT "projet_logistique_repas_statut_check" CHECK (("statut" = ANY (ARRAY['client'::"text", 'production'::"text", 'defraye'::"text"])))
);


ALTER TABLE "public"."projet_logistique_repas" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_logistique_trajets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "sens" "text" DEFAULT 'aller'::"text" NOT NULL,
    "date_trajet" "date",
    "etapes" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "cout" numeric,
    "notes" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_logistique_trajets_sens_check" CHECK (("sens" = ANY (ARRAY['aller'::"text", 'retour'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."projet_logistique_trajets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_logistique_v0_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "entry_id" "uuid" NOT NULL,
    "kind" "text" NOT NULL,
    "storage_path" "text" NOT NULL,
    "filename" "text" NOT NULL,
    "mime_type" "text",
    "size_bytes" bigint,
    "uploaded_by" "uuid",
    "uploaded_by_name" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_logistique_v0_documents_kind_check" CHECK (("kind" = ANY (ARRAY['transport'::"text", 'hebergement'::"text", 'repas'::"text"])))
);


ALTER TABLE "public"."projet_logistique_v0_documents" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_logistique_v0_documents" IS 'Logistique V0 (provisoire) : documents (PDF/PNG/JPG) attachés à une entrée logistique, scopés par sous-bloc (transport/hebergement/repas).';



CREATE TABLE IF NOT EXISTS "public"."projet_logistique_v0_entries" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "transport_text" "text",
    "hebergement_text" "text",
    "repas_text" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid",
    "hidden_kinds" "text"[] DEFAULT '{}'::"text"[] NOT NULL
);


ALTER TABLE "public"."projet_logistique_v0_entries" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_logistique_v0_entries" IS 'Logistique V0 (provisoire) : 1 entrée par membre du projet. 3 champs texte libre + documents séparés via projet_logistique_v0_documents.';



COMMENT ON COLUMN "public"."projet_logistique_v0_entries"."hidden_kinds" IS 'Liste des sous-blocs masqués pour cette entrée. Valeurs : transport, hebergement, repas. Default {} (tous visibles). Cf. LOGV0-10.';



CREATE TABLE IF NOT EXISTS "public"."projet_logistique_v0_global" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "text" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."projet_logistique_v0_global" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_logistique_v0_global" IS 'Logistique V0 (provisoire) : bloc "Infos générales" du projet (1 row par projet). Texte libre + N documents via projet_logistique_v0_global_documents.';



CREATE TABLE IF NOT EXISTS "public"."projet_logistique_v0_global_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "global_id" "uuid" NOT NULL,
    "storage_path" "text" NOT NULL,
    "filename" "text" NOT NULL,
    "mime_type" "text",
    "size_bytes" bigint,
    "uploaded_by" "uuid",
    "uploaded_by_name" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."projet_logistique_v0_global_documents" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_logistique_v0_global_documents" IS 'Logistique V0 (provisoire) : documents (PDF/PNG/JPG) attachés au bloc Global d''un projet.';



CREATE TABLE IF NOT EXISTS "public"."projet_membres" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "contact_id" "uuid",
    "nom" "text",
    "prenom" "text",
    "email" "text",
    "telephone" "text",
    "regime" "text",
    "specialite" "text",
    "tarif_jour" numeric(10,2),
    "movinmotion_statut" "text" DEFAULT 'non_applicable'::"text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "devis_line_id" "uuid",
    "budget_convenu" numeric,
    "movinmotion_contrat_ok" boolean DEFAULT false,
    "category" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "secteur" "text",
    "chauffeur" boolean DEFAULT false NOT NULL,
    "hebergement" "text",
    "presence_days" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "couleur" "text",
    "parent_membre_id" "uuid",
    "arrival_date" "date",
    "arrival_time" "text",
    "logistique_notes" "text",
    "departure_date" "date",
    "departure_time" "text",
    "lot_id" "uuid",
    CONSTRAINT "projet_membres_movinmotion_statut_check" CHECK (("movinmotion_statut" = ANY (ARRAY['non_applicable'::"text", 'a_integrer'::"text", 'integre'::"text", 'contrat_signe'::"text", 'paie_en_cours'::"text", 'paie_terminee'::"text"]))),
    CONSTRAINT "projet_membres_no_self_parent" CHECK ((("parent_membre_id" IS NULL) OR ("parent_membre_id" <> "id"))),
    CONSTRAINT "projet_membres_regime_check" CHECK (("regime" = ANY (ARRAY['Intermittent Technicien'::"text", 'Intermittent Artiste'::"text", 'Interne'::"text", 'Externe'::"text", 'Technique'::"text", 'Frais'::"text"])))
);

ALTER TABLE ONLY "public"."projet_membres" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_membres" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_moodboard_cards" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "section_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "url" "text",
    "title" "text",
    "description" "text",
    "image_url" "text",
    "oembed_html" "text",
    "provider" "text",
    "file_path" "text",
    "content_json" "jsonb",
    "sort_order" real DEFAULT 0 NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "card_link_has_url" CHECK ((("type" <> 'link'::"text") OR ("url" IS NOT NULL))),
    CONSTRAINT "card_note_has_content" CHECK ((("type" <> 'note'::"text") OR ("content_json" IS NOT NULL))),
    CONSTRAINT "card_upload_has_path" CHECK ((("type" <> ALL (ARRAY['image'::"text", 'video'::"text"])) OR ("file_path" IS NOT NULL))),
    CONSTRAINT "projet_moodboard_cards_type_check" CHECK (("type" = ANY (ARRAY['link'::"text", 'image'::"text", 'video'::"text", 'note'::"text"])))
);

ALTER TABLE ONLY "public"."projet_moodboard_cards" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_moodboard_cards" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_moodboard_cards" IS 'MOODBOARD — Cartes du moodboard, type discriminé (link/image/video/note). Pour link : url + metadata fetched via og-fetch. Pour image/video : file_path dans le bucket Storage moodboard. Pour note : content_json (Tiptap).';



COMMENT ON COLUMN "public"."projet_moodboard_cards"."oembed_html" IS 'HTML d''embed officiel pour les providers connus (YouTube/TikTok/Vimeo/Twitter/Instagram). Injecté côté front en mode opt-in (lazy) pour ne pas pénaliser le scroll initial. Fallback : image_url + titre.';



CREATE TABLE IF NOT EXISTS "public"."projet_moodboard_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "card_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_moodboard_comments_body_check" CHECK ((("length"("body") >= 1) AND ("length"("body") <= 2000)))
);

ALTER TABLE ONLY "public"."projet_moodboard_comments" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_moodboard_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_moodboard_comments" IS 'MOODBOARD — Fil de discussion sur une carte du moodboard. Texte simple, 2000 chars max, édition/suppression réservée à l''auteur (RLS).';



CREATE TABLE IF NOT EXISTS "public"."projet_moodboard_reactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "card_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "emoji" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_moodboard_reactions_emoji_check" CHECK (("emoji" = ANY (ARRAY['thumbs_up'::"text", 'heart'::"text", 'fire'::"text", 'zap'::"text"])))
);

ALTER TABLE ONLY "public"."projet_moodboard_reactions" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_moodboard_reactions" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_moodboard_reactions" IS 'MOODBOARD — Réactions emoji légères sur une carte (alternative aux commentaires textuels). 4 emojis fixes : 👍 ❤️ 🔥 ⚡. Un user peut cumuler plusieurs emojis sur une même carte (UNIQUE par triplet).';



CREATE TABLE IF NOT EXISTS "public"."projet_moodboard_sections" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "color" "text",
    "sort_order" real DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_moodboard_sections_nom_check" CHECK ((("length"("nom") >= 1) AND ("length"("nom") <= 80)))
);

ALTER TABLE ONLY "public"."projet_moodboard_sections" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_moodboard_sections" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_moodboard_sections" IS 'MOODBOARD — Sections nommées d''un moodboard projet. Chaque section contient un masonry de cartes (projet_moodboard_cards). Section "Vrac" créée automatiquement à la 1re visite par le front.';



CREATE TABLE IF NOT EXISTS "public"."projet_moodboard_tags" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "card_id" "uuid" NOT NULL,
    "tag" "text" NOT NULL,
    "user_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_moodboard_tags_tag_check" CHECK ((("length"("tag") >= 1) AND ("length"("tag") <= 40)))
);

ALTER TABLE ONLY "public"."projet_moodboard_tags" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_moodboard_tags" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_moodboard_tags" IS 'MOODBOARD — Tags collaboratifs libres sur les cartes. Pattern identique à projet_musique_tags : free-form string normalisé côté JS, autocomplete sur DISTINCT(tag) du projet, UNIQUE(card_id, tag).';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_autorisation_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "autorisation_id" "uuid" NOT NULL,
    "kind" "text" DEFAULT 'comment'::"text" NOT NULL,
    "body" "text" NOT NULL,
    "author_id" "uuid",
    "author_name" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_musique_autorisation_events_kind_check" CHECK (("kind" = ANY (ARRAY['comment'::"text", 'statut'::"text"])))
);


ALTER TABLE "public"."projet_musique_autorisation_events" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_musique_autorisations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "link_id" "uuid" NOT NULL,
    "statut" "text" DEFAULT 'a_lancer'::"text" NOT NULL,
    "envoyee_at" timestamp with time zone,
    "decidee_at" timestamp with time zone,
    "duree_utilisation" "text",
    "contact_label" "text",
    "doc_signe" boolean DEFAULT false NOT NULL,
    "master_url" "text",
    "utilise" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid",
    "updated_by_name" "text",
    "suivi_par" "text",
    CONSTRAINT "projet_musique_autorisations_statut_check" CHECK (("statut" = ANY (ARRAY['a_lancer'::"text", 'envoyee'::"text", 'accordee'::"text", 'refusee'::"text"])))
);


ALTER TABLE "public"."projet_musique_autorisations" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_autorisations" IS 'Suivi des autorisations musique par track × média (link livrable). Opéré en interne et par les RP festival via token (MUS-7).';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_berceau_blocs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "berceau_id" "uuid" NOT NULL,
    "proposition_id" "uuid" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "in_ms" integer DEFAULT 0 NOT NULL,
    "out_ms" integer NOT NULL,
    "fade_in_ms" integer DEFAULT 0 NOT NULL,
    "fade_out_ms" integer DEFAULT 0 NOT NULL,
    "gain" real DEFAULT 1 NOT NULL,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "bloc_coupe_coherente" CHECK (("out_ms" > "in_ms")),
    CONSTRAINT "projet_musique_berceau_blocs_fade_in_ms_check" CHECK (("fade_in_ms" >= 0)),
    CONSTRAINT "projet_musique_berceau_blocs_fade_out_ms_check" CHECK (("fade_out_ms" >= 0)),
    CONSTRAINT "projet_musique_berceau_blocs_gain_check" CHECK ((("gain" >= (0)::double precision) AND ("gain" <= (4)::double precision))),
    CONSTRAINT "projet_musique_berceau_blocs_in_ms_check" CHECK (("in_ms" >= 0)),
    CONSTRAINT "projet_musique_berceau_blocs_out_ms_check" CHECK (("out_ms" > 0))
);


ALTER TABLE "public"."projet_musique_berceau_blocs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_musique_berceaux" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" DEFAULT 'Nouveau berceau'::"text" NOT NULL,
    "livrable_id" "uuid",
    "duree_cible_ms" integer,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_by" "uuid"
);


ALTER TABLE "public"."projet_musique_berceaux" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_berceaux" IS 'Maquettes de bande son : suites ordonnées de morceaux coupés. Objet du projet, pas du livrable.';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "proposition_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "body" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_musique_comments_body_check" CHECK ((("length"("body") >= 1) AND ("length"("body") <= 2000)))
);

ALTER TABLE ONLY "public"."projet_musique_comments" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_musique_comments" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_comments" IS 'MUSIQUES — Fil de discussion sur une proposition. Texte simple, 2000 chars max, édition/suppression réservée à l''auteur (RLS).';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_livrable_link" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "proposition_id" "uuid" NOT NULL,
    "livrable_id" "uuid" NOT NULL,
    "ordre" real,
    "remarque" "text",
    "statut_local" "text" DEFAULT 'proposition'::"text" NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_musique_livrable_link_statut_local_check" CHECK (("statut_local" = ANY (ARRAY['proposition'::"text", 'choix'::"text", 'valide'::"text"])))
);

ALTER TABLE ONLY "public"."projet_musique_livrable_link" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_musique_livrable_link" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_livrable_link" IS 'MUSIQUES MUS-6.1 — Lien N:M proposition ↔ livrable. Une track peut être proposée pour plusieurs livrables avec un ordre, une remarque et un statut de validation client spécifiques au couple.';



COMMENT ON COLUMN "public"."projet_musique_livrable_link"."ordre" IS 'Ordre dans la setlist du livrable. REAL pour fractional ordering. Interprétation libre (séquence ou priorité) selon le contexte.';



COMMENT ON COLUMN "public"."projet_musique_livrable_link"."statut_local" IS 'MUSIQUES MUS-6.8 — Stade interne de sélection pour ce couple track+livrable. 3 valeurs : proposition (candidate par défaut), choix (shortlist), valide (track tranchée pour ce livrable). La validation client + droits/labels sera gérée à part dans l''onglet Autorisations futur.';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_notes" (
    "proposition_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "note" smallint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_musique_notes_note_check" CHECK ((("note" >= 1) AND ("note" <= 5)))
);

ALTER TABLE ONLY "public"."projet_musique_notes" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_musique_notes" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_notes" IS 'MUSIQUES MVP1 — Notes individuelles ★ (1-5) par user sur une proposition. Moyenne agrégée côté front en MVP1. Un user ne peut avoir qu''une seule note par proposition (UPSERT).';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_propositions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "artiste_id" "uuid",
    "artiste_text" "text",
    "titre" "text" NOT NULL,
    "spotify_id" "text",
    "spotify_url" "text",
    "preview_url" "text",
    "cover_url" "text",
    "duration_ms" integer,
    "audio_features" "jsonb",
    "lien_youtube" "text",
    "timecode_start_sec" integer,
    "timecode_end_sec" integer,
    "proposer_id" "uuid",
    "remarques" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "sort_order" real,
    "audio_path" "text",
    "audio_filename" "text",
    "audio_mime" "text",
    "audio_size_bytes" bigint,
    "audio_duree_ms" integer,
    "audio_peaks" "jsonb",
    "audio_uploaded_at" timestamp with time zone,
    "audio_uploaded_by" "uuid",
    CONSTRAINT "projet_musique_propositions_timecode_end_sec_check" CHECK ((("timecode_end_sec" IS NULL) OR ("timecode_end_sec" >= 0))),
    CONSTRAINT "projet_musique_propositions_timecode_start_sec_check" CHECK ((("timecode_start_sec" IS NULL) OR ("timecode_start_sec" >= 0))),
    CONSTRAINT "proposition_has_artiste" CHECK ((("artiste_id" IS NOT NULL) OR (("artiste_text" IS NOT NULL) AND ("artiste_text" <> ''::"text")))),
    CONSTRAINT "timecode_coherent" CHECK ((("timecode_start_sec" IS NULL) OR ("timecode_end_sec" IS NULL) OR ("timecode_end_sec" > "timecode_start_sec")))
);

ALTER TABLE ONLY "public"."projet_musique_propositions" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_musique_propositions" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_propositions" IS 'MUSIQUES MVP1 — Une proposition de titre dans le vrac collaboratif du projet. Lien optionnel artiste_id (annuaire) ou artiste_text (libre). Métadonnées Spotify (audio_features inclus) + lien YouTube full. Cycle de vie : vrac → selectionne → valide_festival → en_nego → accorde.';



COMMENT ON COLUMN "public"."projet_musique_propositions"."audio_features" IS 'Spotify Audio Features : { tempo, energy, danceability, valence, key, loudness, acousticness, instrumentalness, liveness, speechiness, time_signature }. Récupéré lors du match Spotify. Permet la coloration par énergie, le tri par BPM, la recherche IA niveau 3.';



COMMENT ON COLUMN "public"."projet_musique_propositions"."sort_order" IS 'MUSIQUES MUS-3.5 — Position custom dans la liste vrac (drag and drop). NULL = ordre par created_at. REAL pour insertion fractionnaire (éviter renumérotation globale).';



COMMENT ON COLUMN "public"."projet_musique_propositions"."audio_path" IS 'Chemin dans le bucket projet-musique-audio (<project_id>/<uuid>.<ext>). Fichier de TRAVAIL pour le berceau, à ne pas confondre avec le master des autorisations.';



COMMENT ON COLUMN "public"."projet_musique_propositions"."audio_peaks" IS 'Amplitudes normalisées (0-255) calculées au dépôt, pour dessiner la forme d''onde sans redécoder le fichier.';



CREATE TABLE IF NOT EXISTS "public"."projet_musique_tags" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "proposition_id" "uuid" NOT NULL,
    "tag" "text" NOT NULL,
    "user_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_musique_tags_tag_check" CHECK ((("length"("tag") >= 1) AND ("length"("tag") <= 40)))
);

ALTER TABLE ONLY "public"."projet_musique_tags" REPLICA IDENTITY FULL;


ALTER TABLE "public"."projet_musique_tags" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_musique_tags" IS 'MUSIQUES MVP1 — Tags collaboratifs sur une proposition. Free-form string normalisé côté JS. Autocomplete sur DISTINCT(tag) du projet. UNIQUE(proposition_id, tag) pour éviter les doublons.';



CREATE TABLE IF NOT EXISTS "public"."projet_phases" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "nom" "text" NOT NULL,
    "kind" "text" DEFAULT 'autre'::"text" NOT NULL,
    "date_debut" "date" NOT NULL,
    "date_fin" "date" NOT NULL,
    "couleur" "text",
    "notes" "text",
    "event_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_phases_dates_ordered" CHECK (("date_fin" >= "date_debut")),
    CONSTRAINT "projet_phases_kind_check" CHECK (("kind" = ANY (ARRAY['prod'::"text", 'tournage'::"text", 'montage'::"text", 'delivery'::"text", 'off'::"text", 'autre'::"text"])))
);


ALTER TABLE "public"."projet_phases" OWNER TO "postgres";


COMMENT ON TABLE "public"."projet_phases" IS 'Phases projet globales (PROD / TOURNAGE / MONTAGE / DELIVERY / OFF). Répétables dans le temps. Event planning miroir multi-jours unique via event_id.';



COMMENT ON COLUMN "public"."projet_phases"."kind" IS '6 catégories pour code couleur et filtres : prod | tournage | montage | delivery | off | autre.';



CREATE TABLE IF NOT EXISTS "public"."projet_session_membres" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "session_id" "uuid" NOT NULL,
    "membre_id" "uuid" NOT NULL,
    "presence_days" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "arrival_date" "date",
    "arrival_time" "text",
    "departure_date" "date",
    "departure_time" "text",
    "statut" "text" DEFAULT 'planifie'::"text" NOT NULL,
    "notes" "text",
    "legacy_session_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    CONSTRAINT "projet_session_membres_statut_check" CHECK (("statut" = ANY (ARRAY['planifie'::"text", 'confirme'::"text", 'annule'::"text"])))
);


ALTER TABLE "public"."projet_session_membres" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."projet_sessions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_id" "uuid" NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "label" "text",
    "start_date" "date",
    "end_date" "date",
    "presence_days" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "lieu_principal_text" "text",
    "lieu_principal_id" "uuid",
    "couleur" "text",
    "statut" "text" DEFAULT 'planifie'::"text" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "projet_sessions_statut_check" CHECK (("statut" = ANY (ARRAY['planifie'::"text", 'confirme'::"text", 'annule'::"text"])))
);


ALTER TABLE "public"."projet_sessions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "expo_token" "text" NOT NULL,
    "platform" "text",
    "device_name" "text",
    "device_os" "text",
    "app_version" "text",
    "last_seen" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "push_tokens_platform_check" CHECK (("platform" = ANY (ARRAY['ios'::"text", 'android'::"text", 'web'::"text"])))
);


ALTER TABLE "public"."push_tokens" OWNER TO "postgres";


COMMENT ON TABLE "public"."push_tokens" IS 'Tokens Expo Push enregistrés par device. Un user peut avoir N tokens (multi-device).';



CREATE TABLE IF NOT EXISTS "public"."user_settings" (
    "user_id" "uuid" NOT NULL,
    "push_enabled" boolean DEFAULT true NOT NULL,
    "rappel_delai_min" integer DEFAULT 15 NOT NULL,
    "language" "text" DEFAULT 'fr'::"text",
    "theme" "text" DEFAULT 'auto'::"text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "notif_devis" boolean DEFAULT true NOT NULL,
    "notif_prefs" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "user_settings_rappel_delai_min_check" CHECK (("rappel_delai_min" = ANY (ARRAY[5, 15, 30, 45, 60, 120]))),
    CONSTRAINT "user_settings_theme_check" CHECK (("theme" = ANY (ARRAY['auto'::"text", 'light'::"text", 'dark'::"text"])))
);


ALTER TABLE "public"."user_settings" OWNER TO "postgres";


COMMENT ON TABLE "public"."user_settings" IS 'Préférences utilisateur transverses (push, rappels, thème, langue).';



CREATE OR REPLACE VIEW "public"."v_compta_factures" WITH ("security_invoker"='on') AS
 SELECT "f"."id",
    "f"."project_id",
    "f"."devis_id",
    "f"."type",
    "f"."numero",
    "f"."objet",
    "f"."montant_ht",
    "f"."tva_pct",
    "f"."montant_ttc",
    "f"."statut",
    "f"."date_emission",
    "f"."date_envoi",
    "f"."delai_paiement",
    "f"."date_echeance",
    "f"."date_reglement",
    "f"."notes",
    "f"."created_by",
    "f"."created_at",
    "f"."updated_at",
    "f"."qonto_url",
    "f"."lot_id",
    "p"."title" AS "project_title",
    "p"."ref_projet" AS "project_ref",
    "p"."client_id",
    "c"."nom_commercial" AS "client_name",
    COALESCE("f"."lot_id", "d"."lot_id") AS "resolved_lot_id",
    "l"."title" AS "lot_title"
   FROM (((("public"."factures" "f"
     LEFT JOIN "public"."projects" "p" ON (("p"."id" = "f"."project_id")))
     LEFT JOIN "public"."clients" "c" ON (("c"."id" = "p"."client_id")))
     LEFT JOIN "public"."devis" "d" ON (("d"."id" = "f"."devis_id")))
     LEFT JOIN "public"."devis_lots" "l" ON (("l"."id" = COALESCE("f"."lot_id", "d"."lot_id"))));


ALTER VIEW "public"."v_compta_factures" OWNER TO "postgres";


ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."budget_reel"
    ADD CONSTRAINT "budget_reel_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."call_sheet_lignes"
    ADD CONSTRAINT "call_sheet_lignes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."call_sheets"
    ADD CONSTRAINT "call_sheets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."contacts"
    ADD CONSTRAINT "contacts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."contenus_share_tokens"
    ADD CONSTRAINT "contenus_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."contenus_share_tokens"
    ADD CONSTRAINT "contenus_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."cotisation_config"
    ADD CONSTRAINT "cotisation_config_org_id_key_key" UNIQUE ("org_id", "key");



ALTER TABLE ONLY "public"."cotisation_config"
    ADD CONSTRAINT "cotisation_config_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."crew_members"
    ADD CONSTRAINT "crew_members_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deroule_share_tokens"
    ADD CONSTRAINT "deroule_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."deroule_share_tokens"
    ADD CONSTRAINT "deroule_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."devis_audit"
    ADD CONSTRAINT "devis_audit_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis_audit_seen"
    ADD CONSTRAINT "devis_audit_seen_pkey" PRIMARY KEY ("user_id", "devis_id");



ALTER TABLE ONLY "public"."devis_categories"
    ADD CONSTRAINT "devis_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis_ligne_membres"
    ADD CONSTRAINT "devis_ligne_membres_devis_line_id_projet_membre_id_key" UNIQUE ("devis_line_id", "projet_membre_id");



ALTER TABLE ONLY "public"."devis_ligne_membres"
    ADD CONSTRAINT "devis_ligne_membres_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis_lines"
    ADD CONSTRAINT "devis_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_lot_version_unique" UNIQUE ("lot_id", "version_number");



ALTER TABLE ONLY "public"."devis_lots"
    ADD CONSTRAINT "devis_lots_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis_public_events"
    ADD CONSTRAINT "devis_public_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_public_token_key" UNIQUE ("public_token");



ALTER TABLE ONLY "public"."devis_signatures"
    ADD CONSTRAINT "devis_signatures_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_couts"
    ADD CONSTRAINT "embauche_couts_pkey" PRIMARY KEY ("embauche_id");



ALTER TABLE ONLY "public"."embauche_dossiers"
    ADD CONSTRAINT "embauche_dossiers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_frais"
    ADD CONSTRAINT "embauche_frais_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_jours"
    ADD CONSTRAINT "embauche_jours_embauche_id_date_jour_key" UNIQUE ("embauche_id", "date_jour");



ALTER TABLE ONLY "public"."embauche_jours"
    ADD CONSTRAINT "embauche_jours_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_majorations"
    ADD CONSTRAINT "embauche_majorations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."embauche_params"
    ADD CONSTRAINT "embauche_params_pkey" PRIMARY KEY ("org_id", "convention");



ALTER TABLE ONLY "public"."embauches"
    ADD CONSTRAINT "embauches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."equipe_share_tokens"
    ADD CONSTRAINT "equipe_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."equipe_share_tokens"
    ADD CONSTRAINT "equipe_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."event_devis_lines"
    ADD CONSTRAINT "event_devis_lines_event_id_devis_line_id_key" UNIQUE ("event_id", "devis_line_id");



ALTER TABLE ONLY "public"."event_devis_lines"
    ADD CONSTRAINT "event_devis_lines_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_event_id_crew_member_id_key" UNIQUE ("event_id", "crew_member_id");



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_event_id_profile_id_key" UNIQUE ("event_id", "profile_id");



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."event_types"
    ADD CONSTRAINT "event_types_org_id_slug_key" UNIQUE ("org_id", "slug");



ALTER TABLE ONLY "public"."event_types"
    ADD CONSTRAINT "event_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_livrable_etape_id_key" UNIQUE ("livrable_etape_id");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_projet_phase_id_key" UNIQUE ("projet_phase_id");



ALTER TABLE ONLY "public"."factures"
    ADD CONSTRAINT "factures_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."feedback_attachments"
    ADD CONSTRAINT "feedback_attachments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."feedback_comments"
    ADD CONSTRAINT "feedback_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."feedback_tickets"
    ADD CONSTRAINT "feedback_tickets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."fournisseurs"
    ADD CONSTRAINT "fournisseurs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."grille_cc"
    ADD CONSTRAINT "grille_cc_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."invitations_log"
    ADD CONSTRAINT "invitations_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."jours_tournage"
    ADD CONSTRAINT "jours_tournage_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."livrable_blocks"
    ADD CONSTRAINT "livrable_blocks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."livrable_etapes"
    ADD CONSTRAINT "livrable_etapes_event_id_key" UNIQUE ("event_id");



ALTER TABLE ONLY "public"."livrable_etapes"
    ADD CONSTRAINT "livrable_etapes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."livrable_share_tokens"
    ADD CONSTRAINT "livrable_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."livrable_share_tokens"
    ADD CONSTRAINT "livrable_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."livrable_versions"
    ADD CONSTRAINT "livrable_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."logistique_share_tokens"
    ADD CONSTRAINT "logistique_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."logistique_share_tokens"
    ADD CONSTRAINT "logistique_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."materiel_bdd"
    ADD CONSTRAINT "materiel_bdd_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_blocks"
    ADD CONSTRAINT "matos_blocks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_check_tokens"
    ADD CONSTRAINT "matos_check_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_check_tokens"
    ADD CONSTRAINT "matos_check_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."matos_item_comments"
    ADD CONSTRAINT "matos_item_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_item_loueurs"
    ADD CONSTRAINT "matos_item_loueurs_item_id_loueur_id_numero_reference_key" UNIQUE ("item_id", "loueur_id", "numero_reference");



ALTER TABLE ONLY "public"."matos_item_loueurs"
    ADD CONSTRAINT "matos_item_loueurs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_storage_path_key" UNIQUE ("storage_path");



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_list_templates"
    ADD CONSTRAINT "matos_list_templates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_listes"
    ADD CONSTRAINT "matos_listes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."matos_version_attachments"
    ADD CONSTRAINT "matos_version_attachments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_version_loueur_infos"
    ADD CONSTRAINT "matos_version_loueur_infos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."matos_version_loueur_infos"
    ADD CONSTRAINT "matos_version_loueur_infos_version_id_loueur_id_key" UNIQUE ("version_id", "loueur_id");



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_liste_numero_unique" UNIQUE ("matos_liste_id", "numero");



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."metier_template_permissions"
    ADD CONSTRAINT "metier_template_permissions_pkey" PRIMARY KEY ("template_id", "outil_key");



ALTER TABLE ONLY "public"."metiers_template"
    ADD CONSTRAINT "metiers_template_org_id_key_key" UNIQUE ("org_id", "key");



ALTER TABLE ONLY "public"."metiers_template"
    ADD CONSTRAINT "metiers_template_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."minimas_convention"
    ADD CONSTRAINT "minimas_convention_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."minimas_etsce"
    ADD CONSTRAINT "minimas_etsce_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."musique_autor_share_tokens"
    ADD CONSTRAINT "musique_autor_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."musique_autor_share_tokens"
    ADD CONSTRAINT "musique_autor_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."org_settings"
    ADD CONSTRAINT "org_settings_pkey" PRIMARY KEY ("org_id", "key");



ALTER TABLE ONLY "public"."organisations"
    ADD CONSTRAINT "organisations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."outils_catalogue"
    ADD CONSTRAINT "outils_catalogue_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."plan_categories"
    ADD CONSTRAINT "plan_categories_org_id_key_key" UNIQUE ("org_id", "key");



ALTER TABLE ONLY "public"."plan_categories"
    ADD CONSTRAINT "plan_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plan_versions"
    ADD CONSTRAINT "plan_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plan_versions"
    ADD CONSTRAINT "plan_versions_plan_id_version_num_key" UNIQUE ("plan_id", "version_num");



ALTER TABLE ONLY "public"."planning_items"
    ADD CONSTRAINT "planning_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."planning_phases"
    ADD CONSTRAINT "planning_phases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."planning_views"
    ADD CONSTRAINT "planning_views_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_canvas_comments"
    ADD CONSTRAINT "plans_canvas_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_canvas_share_tokens"
    ADD CONSTRAINT "plans_canvas_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_canvas_share_tokens"
    ADD CONSTRAINT "plans_canvas_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."plans_canvas_versions"
    ADD CONSTRAINT "plans_canvas_versions_canvas_id_version_key" UNIQUE ("canvas_id", "version");



ALTER TABLE ONLY "public"."plans_canvas_versions"
    ADD CONSTRAINT "plans_canvas_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans"
    ADD CONSTRAINT "plans_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_share_tokens"
    ADD CONSTRAINT "plans_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."plans_share_tokens"
    ADD CONSTRAINT "plans_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."produits_bdd"
    ADD CONSTRAINT "produits_bdd_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_access_permissions"
    ADD CONSTRAINT "project_access_permissions_pkey" PRIMARY KEY ("user_id", "project_id", "outil_key");



ALTER TABLE ONLY "public"."project_access"
    ADD CONSTRAINT "project_access_pkey" PRIMARY KEY ("user_id", "project_id");



ALTER TABLE ONLY "public"."project_share_tokens"
    ADD CONSTRAINT "project_share_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_share_tokens"
    ADD CONSTRAINT "project_share_tokens_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_artistes"
    ADD CONSTRAINT "projet_artistes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_artistes"
    ADD CONSTRAINT "projet_artistes_project_id_nom_normalise_key" UNIQUE ("project_id", "nom_normalise");



ALTER TABLE ONLY "public"."projet_contenu_events"
    ADD CONSTRAINT "projet_contenu_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_contenu_refs"
    ADD CONSTRAINT "projet_contenu_refs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_contenus"
    ADD CONSTRAINT "projet_contenus_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_deroule_creneau_membres"
    ADD CONSTRAINT "projet_deroule_creneau_membres_creneau_id_membre_id_key" UNIQUE ("creneau_id", "membre_id");



ALTER TABLE ONLY "public"."projet_deroule_creneau_membres"
    ADD CONSTRAINT "projet_deroule_creneau_membres_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_deroule_lanes"
    ADD CONSTRAINT "projet_deroule_lanes_deroule_id_sort_order_key" UNIQUE ("deroule_id", "sort_order");



ALTER TABLE ONLY "public"."projet_deroule_lanes"
    ADD CONSTRAINT "projet_deroule_lanes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_deroules"
    ADD CONSTRAINT "projet_deroules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_deroules"
    ADD CONSTRAINT "projet_deroules_project_id_date_jour_key" UNIQUE ("project_id", "date_jour");



ALTER TABLE ONLY "public"."projet_lieu_maps"
    ADD CONSTRAINT "projet_lieu_maps_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_livrable_config"
    ADD CONSTRAINT "projet_livrable_config_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_livrable_config"
    ADD CONSTRAINT "projet_livrable_config_project_id_key" UNIQUE ("project_id");



ALTER TABLE ONLY "public"."projet_logistique_docs"
    ADD CONSTRAINT "projet_logistique_docs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_hebergement_membres"
    ADD CONSTRAINT "projet_logistique_hebergement_memb_hebergement_id_membre_id_key" UNIQUE ("hebergement_id", "membre_id");



ALTER TABLE ONLY "public"."projet_logistique_hebergement_membres"
    ADD CONSTRAINT "projet_logistique_hebergement_membres_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_hebergements"
    ADD CONSTRAINT "projet_logistique_hebergements_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_nuits"
    ADD CONSTRAINT "projet_logistique_nuits_membre_id_date_nuit_key" UNIQUE ("membre_id", "date_nuit");



ALTER TABLE ONLY "public"."projet_logistique_nuits"
    ADD CONSTRAINT "projet_logistique_nuits_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_repas"
    ADD CONSTRAINT "projet_logistique_repas_membre_id_date_repas_service_key" UNIQUE ("membre_id", "date_repas", "service");



ALTER TABLE ONLY "public"."projet_logistique_repas"
    ADD CONSTRAINT "projet_logistique_repas_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_trajets"
    ADD CONSTRAINT "projet_logistique_trajets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_v0_documents"
    ADD CONSTRAINT "projet_logistique_v0_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_v0_entries"
    ADD CONSTRAINT "projet_logistique_v0_entries_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_v0_entries"
    ADD CONSTRAINT "projet_logistique_v0_entries_project_id_membre_id_key" UNIQUE ("project_id", "membre_id");



ALTER TABLE ONLY "public"."projet_logistique_v0_global_documents"
    ADD CONSTRAINT "projet_logistique_v0_global_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_v0_global"
    ADD CONSTRAINT "projet_logistique_v0_global_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_logistique_v0_global"
    ADD CONSTRAINT "projet_logistique_v0_global_project_id_key" UNIQUE ("project_id");



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_moodboard_cards"
    ADD CONSTRAINT "projet_moodboard_cards_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_moodboard_comments"
    ADD CONSTRAINT "projet_moodboard_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_moodboard_reactions"
    ADD CONSTRAINT "projet_moodboard_reactions_card_id_user_id_emoji_key" UNIQUE ("card_id", "user_id", "emoji");



ALTER TABLE ONLY "public"."projet_moodboard_reactions"
    ADD CONSTRAINT "projet_moodboard_reactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_moodboard_sections"
    ADD CONSTRAINT "projet_moodboard_sections_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_moodboard_tags"
    ADD CONSTRAINT "projet_moodboard_tags_card_id_tag_key" UNIQUE ("card_id", "tag");



ALTER TABLE ONLY "public"."projet_moodboard_tags"
    ADD CONSTRAINT "projet_moodboard_tags_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_autorisation_events"
    ADD CONSTRAINT "projet_musique_autorisation_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_autorisations"
    ADD CONSTRAINT "projet_musique_autorisations_link_id_key" UNIQUE ("link_id");



ALTER TABLE ONLY "public"."projet_musique_autorisations"
    ADD CONSTRAINT "projet_musique_autorisations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_berceau_blocs"
    ADD CONSTRAINT "projet_musique_berceau_blocs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_berceaux"
    ADD CONSTRAINT "projet_musique_berceaux_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_comments"
    ADD CONSTRAINT "projet_musique_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_livrable_link"
    ADD CONSTRAINT "projet_musique_livrable_link_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_livrable_link"
    ADD CONSTRAINT "projet_musique_livrable_link_proposition_id_livrable_id_key" UNIQUE ("proposition_id", "livrable_id");



ALTER TABLE ONLY "public"."projet_musique_notes"
    ADD CONSTRAINT "projet_musique_notes_pkey" PRIMARY KEY ("proposition_id", "user_id");



ALTER TABLE ONLY "public"."projet_musique_propositions"
    ADD CONSTRAINT "projet_musique_propositions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_tags"
    ADD CONSTRAINT "projet_musique_tags_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_musique_tags"
    ADD CONSTRAINT "projet_musique_tags_proposition_id_tag_key" UNIQUE ("proposition_id", "tag");



ALTER TABLE ONLY "public"."projet_phases"
    ADD CONSTRAINT "projet_phases_event_id_key" UNIQUE ("event_id");



ALTER TABLE ONLY "public"."projet_phases"
    ADD CONSTRAINT "projet_phases_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_session_membres"
    ADD CONSTRAINT "projet_session_membres_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_session_membres"
    ADD CONSTRAINT "projet_session_membres_session_id_membre_id_key" UNIQUE ("session_id", "membre_id");



ALTER TABLE ONLY "public"."projet_sessions"
    ADD CONSTRAINT "projet_sessions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."projet_sessions"
    ADD CONSTRAINT "projet_sessions_project_id_sort_order_key" UNIQUE ("project_id", "sort_order");



ALTER TABLE ONLY "public"."push_tokens"
    ADD CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_tokens"
    ADD CONSTRAINT "push_tokens_user_id_expo_token_key" UNIQUE ("user_id", "expo_token");



ALTER TABLE ONLY "public"."user_settings"
    ADD CONSTRAINT "user_settings_pkey" PRIMARY KEY ("user_id");



CREATE INDEX "budget_reel_lot_id_idx" ON "public"."budget_reel" USING "btree" ("lot_id");



CREATE INDEX "contenus_share_tokens_project_idx" ON "public"."contenus_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "contenus_share_tokens_token_idx" ON "public"."contenus_share_tokens" USING "btree" ("token");



CREATE INDEX "deroule_share_tokens_active_idx" ON "public"."deroule_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "deroule_share_tokens_project_idx" ON "public"."deroule_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "deroule_share_tokens_token_idx" ON "public"."deroule_share_tokens" USING "btree" ("token");



CREATE INDEX "devis_audit_devis_idx" ON "public"."devis_audit" USING "btree" ("devis_id", "created_at" DESC);



CREATE INDEX "devis_lot_id_idx" ON "public"."devis" USING "btree" ("lot_id");



CREATE INDEX "devis_lots_project_id_idx" ON "public"."devis_lots" USING "btree" ("project_id");



CREATE UNIQUE INDEX "devis_lots_public_token_idx" ON "public"."devis_lots" USING "btree" ("public_token");



CREATE INDEX "devis_public_events_devis_idx" ON "public"."devis_public_events" USING "btree" ("devis_id", "created_at" DESC);



CREATE INDEX "devis_signatures_devis_idx" ON "public"."devis_signatures" USING "btree" ("devis_id", "created_at" DESC);



CREATE UNIQUE INDEX "devis_signatures_tx_idx" ON "public"."devis_signatures" USING "btree" ("transaction_id");



CREATE INDEX "embauche_fiche_tokens_dossier_idx" ON "public"."embauche_fiche_tokens" USING "btree" ("dossier_id");



CREATE UNIQUE INDEX "embauche_fiche_tokens_embauche_vivant_idx" ON "public"."embauche_fiche_tokens" USING "btree" ("embauche_id") WHERE (("embauche_id" IS NOT NULL) AND ("revoked_at" IS NULL));



CREATE UNIQUE INDEX "embauche_fiche_tokens_token_idx" ON "public"."embauche_fiche_tokens" USING "btree" ("token");



CREATE INDEX "equipe_share_tokens_active_idx" ON "public"."equipe_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "equipe_share_tokens_project_idx" ON "public"."equipe_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "equipe_share_tokens_token_idx" ON "public"."equipe_share_tokens" USING "btree" ("token");



CREATE INDEX "event_devis_lines_devis_line_id_idx" ON "public"."event_devis_lines" USING "btree" ("devis_line_id");



CREATE INDEX "event_devis_lines_event_id_idx" ON "public"."event_devis_lines" USING "btree" ("event_id");



CREATE INDEX "event_members_crew_member_id_idx" ON "public"."event_members" USING "btree" ("crew_member_id");



CREATE INDEX "event_members_crew_status_idx" ON "public"."event_members" USING "btree" ("crew_member_id", "status") WHERE ("crew_member_id" IS NOT NULL);



CREATE INDEX "event_members_event_id_idx" ON "public"."event_members" USING "btree" ("event_id");



CREATE INDEX "event_members_profile_id_idx" ON "public"."event_members" USING "btree" ("profile_id");



CREATE INDEX "event_members_profile_status_idx" ON "public"."event_members" USING "btree" ("profile_id", "status") WHERE ("profile_id" IS NOT NULL);



CREATE INDEX "event_types_archived_idx" ON "public"."event_types" USING "btree" ("org_id", "archived");



CREATE INDEX "event_types_org_id_idx" ON "public"."event_types" USING "btree" ("org_id");



CREATE INDEX "events_livrable_etape_idx" ON "public"."events" USING "btree" ("livrable_etape_id") WHERE ("livrable_etape_id" IS NOT NULL);



CREATE INDEX "events_lot_id_idx" ON "public"."events" USING "btree" ("lot_id");



CREATE INDEX "events_metadata_idx" ON "public"."events" USING "gin" ("metadata");



CREATE INDEX "events_project_id_idx" ON "public"."events" USING "btree" ("project_id");



CREATE INDEX "events_project_range_idx" ON "public"."events" USING "btree" ("project_id", "starts_at", "ends_at");



CREATE INDEX "events_projet_phase_idx" ON "public"."events" USING "btree" ("projet_phase_id") WHERE ("projet_phase_id" IS NOT NULL);



CREATE INDEX "events_starts_at_idx" ON "public"."events" USING "btree" ("starts_at");



CREATE INDEX "events_type_id_idx" ON "public"."events" USING "btree" ("type_id");



CREATE INDEX "factures_lot_id_idx" ON "public"."factures" USING "btree" ("lot_id");



CREATE INDEX "ical_tokens_org_id_idx" ON "public"."ical_tokens" USING "btree" ("org_id");



CREATE INDEX "ical_tokens_project_id_idx" ON "public"."ical_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "ical_tokens_token_idx" ON "public"."ical_tokens" USING "btree" ("token");



CREATE INDEX "ical_tokens_user_id_idx" ON "public"."ical_tokens" USING "btree" ("user_id");



CREATE INDEX "idx_budget_reel_line" ON "public"."budget_reel" USING "btree" ("devis_line_id");



CREATE INDEX "idx_budget_reel_project" ON "public"."budget_reel" USING "btree" ("project_id");



CREATE INDEX "idx_clients_statut" ON "public"."clients" USING "btree" ("statut");



CREATE INDEX "idx_clients_type_client" ON "public"."clients" USING "btree" ("type_client");



CREATE INDEX "idx_clients_ville" ON "public"."clients" USING "btree" ("ville");



CREATE INDEX "idx_contacts_org" ON "public"."contacts" USING "btree" ("org_id");



CREATE INDEX "idx_contacts_regime" ON "public"."contacts" USING "btree" ("regime");



CREATE INDEX "idx_contacts_ville" ON "public"."contacts" USING "btree" ("ville");



CREATE INDEX "idx_contenu_events_contenu" ON "public"."projet_contenu_events" USING "btree" ("contenu_id", "created_at");



CREATE INDEX "idx_contenu_events_project" ON "public"."projet_contenu_events" USING "btree" ("project_id");



CREATE INDEX "idx_contenu_refs_project" ON "public"."projet_contenu_refs" USING "btree" ("project_id", "kind");



CREATE UNIQUE INDEX "idx_contenu_refs_unique" ON "public"."projet_contenu_refs" USING "btree" ("project_id", "kind", "lower"("valeur"));



CREATE INDEX "idx_contenus_artiste" ON "public"."projet_contenus" USING "btree" ("artiste_id");



CREATE INDEX "idx_contenus_project" ON "public"."projet_contenus" USING "btree" ("project_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "idx_devis_lines_cat" ON "public"."devis_lines" USING "btree" ("category_id");



CREATE INDEX "idx_devis_lines_devis" ON "public"."devis_lines" USING "btree" ("devis_id");



CREATE INDEX "idx_devis_lines_fournisseur_id" ON "public"."devis_lines" USING "btree" ("fournisseur_id");



CREATE INDEX "idx_devis_project" ON "public"."devis" USING "btree" ("project_id");



CREATE INDEX "idx_dlm_line" ON "public"."devis_ligne_membres" USING "btree" ("devis_line_id");



CREATE INDEX "idx_dlm_membre" ON "public"."devis_ligne_membres" USING "btree" ("projet_membre_id");



CREATE INDEX "idx_embauche_dossiers_argent" ON "public"."embauche_dossiers" USING "btree" ("org_id") WHERE ("cotisations_prelevees_le" IS NULL);



CREATE INDEX "idx_embauche_dossiers_org" ON "public"."embauche_dossiers" USING "btree" ("org_id", "statut");



CREATE INDEX "idx_embauche_dossiers_project" ON "public"."embauche_dossiers" USING "btree" ("project_id") WHERE ("project_id" IS NOT NULL);



CREATE INDEX "idx_embauche_fiches_attente" ON "public"."embauche_fiches" USING "btree" ("org_id") WHERE ("statut" = 'en_attente'::"text");



CREATE INDEX "idx_embauche_fiches_dossier" ON "public"."embauche_fiches" USING "btree" ("dossier_id", "created_at" DESC);



CREATE INDEX "idx_embauche_fiches_email" ON "public"."embauche_fiches" USING "btree" ("lower"("email")) WHERE ("email" IS NOT NULL);



CREATE INDEX "idx_embauche_frais_embauche" ON "public"."embauche_frais" USING "btree" ("embauche_id", "sort_order");



CREATE INDEX "idx_embauche_jours_date" ON "public"."embauche_jours" USING "btree" ("date_jour");



CREATE INDEX "idx_embauche_jours_embauche" ON "public"."embauche_jours" USING "btree" ("embauche_id", "date_jour");



CREATE UNIQUE INDEX "idx_embauche_majorations_uniq" ON "public"."embauche_majorations" USING "btree" ("embauche_id", "kind", COALESCE("semaine", '1970-01-01'::"date"), "taux");



CREATE INDEX "idx_embauches_contact" ON "public"."embauches" USING "btree" ("contact_id") WHERE ("contact_id" IS NOT NULL);



CREATE INDEX "idx_embauches_dossier" ON "public"."embauches" USING "btree" ("dossier_id", "sort_order");



CREATE INDEX "idx_factures_project" ON "public"."factures" USING "btree" ("project_id");



CREATE INDEX "idx_factures_statut" ON "public"."factures" USING "btree" ("statut");



CREATE INDEX "idx_feedback_attachments_ticket" ON "public"."feedback_attachments" USING "btree" ("ticket_id");



CREATE INDEX "idx_feedback_comments_ticket" ON "public"."feedback_comments" USING "btree" ("ticket_id", "created_at");



CREATE INDEX "idx_feedback_tickets_duplicate_of" ON "public"."feedback_tickets" USING "btree" ("duplicate_of") WHERE ("duplicate_of" IS NOT NULL);



CREATE INDEX "idx_feedback_tickets_status" ON "public"."feedback_tickets" USING "btree" ("status", "created_at" DESC);



CREATE INDEX "idx_feedback_tickets_type" ON "public"."feedback_tickets" USING "btree" ("type");



CREATE INDEX "idx_feedback_tickets_user" ON "public"."feedback_tickets" USING "btree" ("user_id", "created_at" DESC);



CREATE INDEX "idx_fournisseurs_actif" ON "public"."fournisseurs" USING "btree" ("actif");



CREATE INDEX "idx_fournisseurs_loueur_matos" ON "public"."fournisseurs" USING "btree" ("org_id") WHERE ("is_loueur_matos" = true);



CREATE INDEX "idx_fournisseurs_org" ON "public"."fournisseurs" USING "btree" ("org_id");



CREATE INDEX "idx_invitations_log_contact" ON "public"."invitations_log" USING "btree" ("contact_id");



CREATE INDEX "idx_invitations_log_email" ON "public"."invitations_log" USING "btree" ("lower"("email"));



CREATE INDEX "idx_invitations_log_org" ON "public"."invitations_log" USING "btree" ("org_id");



CREATE INDEX "idx_invitations_log_pending" ON "public"."invitations_log" USING "btree" ("org_id", "accepted_at") WHERE ("accepted_at" IS NULL);



CREATE INDEX "idx_jours_tournage_project" ON "public"."jours_tournage" USING "btree" ("project_id");



CREATE INDEX "idx_logi_docs_parent" ON "public"."projet_logistique_docs" USING "btree" ("parent_type", "parent_id");



CREATE INDEX "idx_logi_docs_project" ON "public"."projet_logistique_docs" USING "btree" ("project_id");



CREATE INDEX "idx_logi_heb_membres_membre" ON "public"."projet_logistique_hebergement_membres" USING "btree" ("membre_id");



CREATE INDEX "idx_logi_heb_membres_project" ON "public"."projet_logistique_hebergement_membres" USING "btree" ("project_id");



CREATE INDEX "idx_logi_hebergements_project" ON "public"."projet_logistique_hebergements" USING "btree" ("project_id", "sort_order");



CREATE INDEX "idx_logi_nuits_hebergement" ON "public"."projet_logistique_nuits" USING "btree" ("hebergement_id");



CREATE INDEX "idx_logi_nuits_project" ON "public"."projet_logistique_nuits" USING "btree" ("project_id", "date_nuit");



CREATE INDEX "idx_logi_repas_project" ON "public"."projet_logistique_repas" USING "btree" ("project_id", "date_repas");



CREATE INDEX "idx_logi_trajets_membre" ON "public"."projet_logistique_trajets" USING "btree" ("membre_id", "sort_order");



CREATE INDEX "idx_logi_trajets_project" ON "public"."projet_logistique_trajets" USING "btree" ("project_id", "date_trajet");



CREATE INDEX "idx_logistique_v0_documents_entry_kind" ON "public"."projet_logistique_v0_documents" USING "btree" ("entry_id", "kind", "created_at");



CREATE INDEX "idx_logistique_v0_entries_project" ON "public"."projet_logistique_v0_entries" USING "btree" ("project_id");



CREATE INDEX "idx_logistique_v0_global_documents_global" ON "public"."projet_logistique_v0_global_documents" USING "btree" ("global_id", "created_at");



CREATE INDEX "idx_logistique_v0_global_project" ON "public"."projet_logistique_v0_global" USING "btree" ("project_id");



CREATE INDEX "idx_metiers_template_base" ON "public"."metiers_template" USING "btree" ("base_template_id");



CREATE INDEX "idx_metiers_template_org" ON "public"."metiers_template" USING "btree" ("org_id");



CREATE UNIQUE INDEX "idx_minimas_convention_unique" ON "public"."minimas_convention" USING "btree" ("poste", "type_oeuvre", "is_specialise", "unite");



CREATE INDEX "idx_minimas_etsce_filiere" ON "public"."minimas_etsce" USING "btree" ("filiere");



CREATE UNIQUE INDEX "idx_minimas_etsce_poste" ON "public"."minimas_etsce" USING "btree" ("poste");



CREATE INDEX "idx_minimas_full" ON "public"."minimas_convention" USING "btree" ("type_oeuvre", "unite", "poste", "is_specialise");



CREATE INDEX "idx_minimas_poste" ON "public"."minimas_convention" USING "btree" ("poste");



CREATE INDEX "idx_minimas_type" ON "public"."minimas_convention" USING "btree" ("type_oeuvre");



CREATE INDEX "idx_minimas_unite" ON "public"."minimas_convention" USING "btree" ("unite");



CREATE INDEX "idx_moodboard_cards_created_by" ON "public"."projet_moodboard_cards" USING "btree" ("created_by") WHERE ("created_by" IS NOT NULL);



CREATE INDEX "idx_moodboard_cards_section_order" ON "public"."projet_moodboard_cards" USING "btree" ("section_id", "sort_order");



CREATE INDEX "idx_moodboard_comments_card" ON "public"."projet_moodboard_comments" USING "btree" ("card_id", "created_at" DESC);



CREATE INDEX "idx_moodboard_comments_user" ON "public"."projet_moodboard_comments" USING "btree" ("user_id");



CREATE INDEX "idx_moodboard_reactions_card" ON "public"."projet_moodboard_reactions" USING "btree" ("card_id");



CREATE INDEX "idx_moodboard_sections_project_order" ON "public"."projet_moodboard_sections" USING "btree" ("project_id", "sort_order");



CREATE INDEX "idx_moodboard_tags_card" ON "public"."projet_moodboard_tags" USING "btree" ("card_id");



CREATE INDEX "idx_moodboard_tags_tag" ON "public"."projet_moodboard_tags" USING "btree" ("tag");



CREATE INDEX "idx_moodboard_tags_user" ON "public"."projet_moodboard_tags" USING "btree" ("user_id") WHERE ("user_id" IS NOT NULL);



CREATE INDEX "idx_musique_autor_events_autor" ON "public"."projet_musique_autorisation_events" USING "btree" ("autorisation_id", "created_at");



CREATE INDEX "idx_musique_autor_events_project" ON "public"."projet_musique_autorisation_events" USING "btree" ("project_id");



CREATE INDEX "idx_musique_autor_project" ON "public"."projet_musique_autorisations" USING "btree" ("project_id");



CREATE INDEX "idx_musique_berceau_blocs_berceau" ON "public"."projet_musique_berceau_blocs" USING "btree" ("berceau_id", "sort_order");



CREATE INDEX "idx_musique_berceau_blocs_project" ON "public"."projet_musique_berceau_blocs" USING "btree" ("project_id");



CREATE INDEX "idx_musique_berceaux_project" ON "public"."projet_musique_berceaux" USING "btree" ("project_id");



CREATE INDEX "idx_musique_comments_proposition" ON "public"."projet_musique_comments" USING "btree" ("proposition_id", "created_at" DESC);



CREATE INDEX "idx_musique_comments_user" ON "public"."projet_musique_comments" USING "btree" ("user_id");



CREATE INDEX "idx_musique_livrable_link_livrable_ordre" ON "public"."projet_musique_livrable_link" USING "btree" ("livrable_id", "ordre", "created_at");



CREATE INDEX "idx_musique_livrable_link_proposition" ON "public"."projet_musique_livrable_link" USING "btree" ("proposition_id");



CREATE INDEX "idx_musique_notes_user_id" ON "public"."projet_musique_notes" USING "btree" ("user_id");



CREATE INDEX "idx_musique_propositions_artiste_id" ON "public"."projet_musique_propositions" USING "btree" ("artiste_id") WHERE ("artiste_id" IS NOT NULL);



CREATE INDEX "idx_musique_propositions_audio" ON "public"."projet_musique_propositions" USING "btree" ("project_id") WHERE ("audio_path" IS NOT NULL);



CREATE INDEX "idx_musique_propositions_project_id" ON "public"."projet_musique_propositions" USING "btree" ("project_id");



CREATE INDEX "idx_musique_propositions_sort_order" ON "public"."projet_musique_propositions" USING "btree" ("project_id", "sort_order") WHERE ("sort_order" IS NOT NULL);



CREATE INDEX "idx_musique_propositions_spotify_id" ON "public"."projet_musique_propositions" USING "btree" ("spotify_id") WHERE ("spotify_id" IS NOT NULL);



CREATE INDEX "idx_musique_tags_proposition_id" ON "public"."projet_musique_tags" USING "btree" ("proposition_id");



CREATE INDEX "idx_musique_tags_tag" ON "public"."projet_musique_tags" USING "btree" ("tag");



CREATE INDEX "idx_planning_items_phase" ON "public"."planning_items" USING "btree" ("phase_id");



CREATE INDEX "idx_planning_items_project" ON "public"."planning_items" USING "btree" ("project_id");



CREATE INDEX "idx_planning_phases_project" ON "public"."planning_phases" USING "btree" ("project_id");



CREATE INDEX "idx_project_access_project" ON "public"."project_access" USING "btree" ("project_id");



CREATE INDEX "idx_project_access_user" ON "public"."project_access" USING "btree" ("user_id");



CREATE INDEX "idx_projects_archived_at" ON "public"."projects" USING "btree" ("org_id", "archived_at");



CREATE INDEX "idx_projects_types_projet" ON "public"."projects" USING "gin" ("types_projet");



CREATE INDEX "idx_projet_artistes_project_id" ON "public"."projet_artistes" USING "btree" ("project_id");



CREATE INDEX "idx_projet_artistes_spotify_id" ON "public"."projet_artistes" USING "btree" ("spotify_artist_id") WHERE ("spotify_artist_id" IS NOT NULL);



CREATE INDEX "idx_projet_deroule_creneau_membres_creneau" ON "public"."projet_deroule_creneau_membres" USING "btree" ("creneau_id");



CREATE INDEX "idx_projet_deroule_creneau_membres_membre" ON "public"."projet_deroule_creneau_membres" USING "btree" ("membre_id");



CREATE INDEX "idx_projet_deroule_creneaux_artiste_id" ON "public"."projet_deroule_creneaux" USING "btree" ("artiste_id") WHERE ("artiste_id" IS NOT NULL);



CREATE INDEX "idx_projet_deroule_creneaux_deroule" ON "public"."projet_deroule_creneaux" USING "btree" ("deroule_id", "heure_debut_min");



CREATE INDEX "idx_projet_deroule_creneaux_lane" ON "public"."projet_deroule_creneaux" USING "btree" ("lane_id") WHERE ("lane_id" IS NOT NULL);



CREATE INDEX "idx_projet_deroule_lanes_deroule" ON "public"."projet_deroule_lanes" USING "btree" ("deroule_id", "sort_order");



CREATE INDEX "idx_projet_deroule_lanes_deroule_type" ON "public"."projet_deroule_lanes" USING "btree" ("deroule_id", "type", "sort_order");



CREATE UNIQUE INDEX "idx_projet_deroule_lanes_unique_membre" ON "public"."projet_deroule_lanes" USING "btree" ("deroule_id", "membre_id") WHERE ("type" = 'personne'::"text");



CREATE INDEX "idx_projet_deroules_project" ON "public"."projet_deroules" USING "btree" ("project_id");



CREATE INDEX "idx_projet_membres_contact" ON "public"."projet_membres" USING "btree" ("contact_id");



CREATE INDEX "idx_projet_membres_lot_id" ON "public"."projet_membres" USING "btree" ("lot_id") WHERE ("lot_id" IS NOT NULL);



CREATE INDEX "idx_projet_membres_parent" ON "public"."projet_membres" USING "btree" ("parent_membre_id");



CREATE INDEX "idx_projet_membres_project" ON "public"."projet_membres" USING "btree" ("project_id");



CREATE INDEX "idx_projet_membres_project_category_sort" ON "public"."projet_membres" USING "btree" ("project_id", "category", "sort_order");



CREATE INDEX "idx_projet_session_membres_legacy" ON "public"."projet_session_membres" USING "btree" ("legacy_session_id") WHERE ("legacy_session_id" IS NOT NULL);



CREATE UNIQUE INDEX "idx_projet_session_membres_legacy_unique" ON "public"."projet_session_membres" USING "btree" ("legacy_session_id") WHERE ("legacy_session_id" IS NOT NULL);



CREATE INDEX "idx_projet_session_membres_membre" ON "public"."projet_session_membres" USING "btree" ("membre_id");



CREATE INDEX "idx_projet_session_membres_project" ON "public"."projet_session_membres" USING "btree" ("project_id");



CREATE INDEX "idx_projet_session_membres_session" ON "public"."projet_session_membres" USING "btree" ("session_id");



CREATE INDEX "idx_projet_sessions_dates" ON "public"."projet_sessions" USING "btree" ("start_date", "end_date");



CREATE INDEX "idx_projet_sessions_project" ON "public"."projet_sessions" USING "btree" ("project_id", "sort_order");



CREATE INDEX "livrable_blocks_devis_lot_id_idx" ON "public"."livrable_blocks" USING "btree" ("devis_lot_id") WHERE ("devis_lot_id" IS NOT NULL);



CREATE INDEX "livrable_blocks_project_idx" ON "public"."livrable_blocks" USING "btree" ("project_id") WHERE ("deleted_at" IS NULL);



CREATE INDEX "livrable_blocks_project_sort_idx" ON "public"."livrable_blocks" USING "btree" ("project_id", "sort_order") WHERE ("deleted_at" IS NULL);



CREATE INDEX "livrable_etapes_assignee_idx" ON "public"."livrable_etapes" USING "btree" ("assignee_profile_id") WHERE ("assignee_profile_id" IS NOT NULL);



CREATE INDEX "livrable_etapes_deleted_at_idx" ON "public"."livrable_etapes" USING "btree" ("deleted_at") WHERE ("deleted_at" IS NOT NULL);



CREATE INDEX "livrable_etapes_event_type_idx" ON "public"."livrable_etapes" USING "btree" ("event_type_id") WHERE ("event_type_id" IS NOT NULL);



CREATE INDEX "livrable_etapes_livrable_idx" ON "public"."livrable_etapes" USING "btree" ("livrable_id");



CREATE INDEX "livrable_etapes_livrable_sort_idx" ON "public"."livrable_etapes" USING "btree" ("livrable_id", "sort_order");



CREATE INDEX "livrable_share_tokens_active_idx" ON "public"."livrable_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "livrable_share_tokens_project_idx" ON "public"."livrable_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "livrable_share_tokens_token_idx" ON "public"."livrable_share_tokens" USING "btree" ("token");



CREATE INDEX "livrable_versions_date_envoi_prevu_idx" ON "public"."livrable_versions" USING "btree" ("date_envoi_prevu") WHERE ("date_envoi_prevu" IS NOT NULL);



CREATE INDEX "livrable_versions_deleted_at_idx" ON "public"."livrable_versions" USING "btree" ("deleted_at") WHERE ("deleted_at" IS NOT NULL);



CREATE INDEX "livrable_versions_livrable_idx" ON "public"."livrable_versions" USING "btree" ("livrable_id");



CREATE INDEX "livrable_versions_livrable_sort_idx" ON "public"."livrable_versions" USING "btree" ("livrable_id", "sort_order");



CREATE INDEX "livrables_assignee_idx" ON "public"."livrables" USING "btree" ("assignee_profile_id") WHERE (("deleted_at" IS NULL) AND ("assignee_profile_id" IS NOT NULL));



CREATE UNIQUE INDEX "livrables_block_numero_unique" ON "public"."livrables" USING "btree" ("block_id", "numero") WHERE ("deleted_at" IS NULL);



CREATE INDEX "livrables_block_sort_idx" ON "public"."livrables" USING "btree" ("block_id", "sort_order") WHERE ("deleted_at" IS NULL);



CREATE INDEX "livrables_devis_lot_idx" ON "public"."livrables" USING "btree" ("devis_lot_id") WHERE (("deleted_at" IS NULL) AND ("devis_lot_id" IS NOT NULL));



CREATE INDEX "livrables_project_date_idx" ON "public"."livrables" USING "btree" ("project_id", "date_livraison") WHERE ("deleted_at" IS NULL);



CREATE INDEX "locations_org_id_idx" ON "public"."locations" USING "btree" ("org_id");



CREATE INDEX "logistique_share_tokens_active_idx" ON "public"."logistique_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "logistique_share_tokens_project_idx" ON "public"."logistique_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "logistique_share_tokens_token_idx" ON "public"."logistique_share_tokens" USING "btree" ("token");



CREATE INDEX "materiel_bdd_nom_lower_idx" ON "public"."materiel_bdd" USING "btree" ("org_id", "lower"("nom"));



CREATE INDEX "materiel_bdd_org_idx" ON "public"."materiel_bdd" USING "btree" ("org_id");



CREATE INDEX "materiel_bdd_tags_idx" ON "public"."materiel_bdd" USING "gin" ("tags");



CREATE INDEX "matos_blocks_version_idx" ON "public"."matos_blocks" USING "btree" ("version_id");



CREATE INDEX "matos_check_tokens_phase_idx" ON "public"."matos_check_tokens" USING "btree" ("version_id", "phase") WHERE ("revoked_at" IS NULL);



CREATE UNIQUE INDEX "matos_check_tokens_token_idx" ON "public"."matos_check_tokens" USING "btree" ("token");



CREATE INDEX "matos_check_tokens_version_idx" ON "public"."matos_check_tokens" USING "btree" ("version_id");



CREATE INDEX "matos_item_comments_block_idx" ON "public"."matos_item_comments" USING "btree" ("block_id", "created_at") WHERE ("block_id" IS NOT NULL);



CREATE INDEX "matos_item_comments_item_idx" ON "public"."matos_item_comments" USING "btree" ("item_id", "created_at");



CREATE INDEX "matos_item_comments_kind_idx" ON "public"."matos_item_comments" USING "btree" ("kind");



CREATE INDEX "matos_item_loueurs_item_idx" ON "public"."matos_item_loueurs" USING "btree" ("item_id");



CREATE INDEX "matos_item_loueurs_loueur_idx" ON "public"."matos_item_loueurs" USING "btree" ("loueur_id");



CREATE INDEX "matos_item_photos_block_idx" ON "public"."matos_item_photos" USING "btree" ("block_id") WHERE ("block_id" IS NOT NULL);



CREATE INDEX "matos_item_photos_item_idx" ON "public"."matos_item_photos" USING "btree" ("item_id") WHERE ("item_id" IS NOT NULL);



CREATE INDEX "matos_item_photos_version_idx" ON "public"."matos_item_photos" USING "btree" ("version_id");



CREATE INDEX "matos_items_active_idx" ON "public"."matos_items" USING "btree" ("block_id") WHERE ("removed_at" IS NULL);



CREATE INDEX "matos_items_added_check_idx" ON "public"."matos_items" USING "btree" ("block_id") WHERE ("added_during_check" = true);



CREATE INDEX "matos_items_bdd_idx" ON "public"."matos_items" USING "btree" ("materiel_bdd_id") WHERE ("materiel_bdd_id" IS NOT NULL);



CREATE INDEX "matos_items_block_idx" ON "public"."matos_items" USING "btree" ("block_id");



CREATE INDEX "matos_items_flag_idx" ON "public"."matos_items" USING "btree" ("block_id") WHERE ("flag" <> 'ok'::"text");



CREATE INDEX "matos_list_templates_org_idx" ON "public"."matos_list_templates" USING "btree" ("org_id");



CREATE INDEX "matos_listes_project_idx" ON "public"."matos_listes" USING "btree" ("project_id");



CREATE INDEX "matos_share_tokens_active_idx" ON "public"."matos_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "matos_share_tokens_project_idx" ON "public"."matos_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "matos_share_tokens_token_idx" ON "public"."matos_share_tokens" USING "btree" ("token");



CREATE INDEX "matos_version_attachments_version_idx" ON "public"."matos_version_attachments" USING "btree" ("version_id");



CREATE INDEX "matos_version_loueur_infos_loueur_idx" ON "public"."matos_version_loueur_infos" USING "btree" ("loueur_id");



CREATE INDEX "matos_version_loueur_infos_version_idx" ON "public"."matos_version_loueur_infos" USING "btree" ("version_id");



CREATE INDEX "matos_versions_active_idx" ON "public"."matos_versions" USING "btree" ("project_id") WHERE (("is_active" = true) AND ("archived_at" IS NULL));



CREATE INDEX "matos_versions_liste_active_idx" ON "public"."matos_versions" USING "btree" ("matos_liste_id") WHERE (("is_active" = true) AND ("archived_at" IS NULL));



CREATE INDEX "matos_versions_liste_idx" ON "public"."matos_versions" USING "btree" ("matos_liste_id");



CREATE INDEX "matos_versions_project_idx" ON "public"."matos_versions" USING "btree" ("project_id");



CREATE INDEX "musique_autor_share_tokens_project_idx" ON "public"."musique_autor_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "musique_autor_share_tokens_token_idx" ON "public"."musique_autor_share_tokens" USING "btree" ("token");



CREATE INDEX "notifications_type_created_idx" ON "public"."notifications" USING "btree" ("type", "created_at" DESC);



CREATE INDEX "notifications_user_id_created_idx" ON "public"."notifications" USING "btree" ("user_id", "created_at" DESC);



CREATE INDEX "notifications_user_id_lu_idx" ON "public"."notifications" USING "btree" ("user_id", "lu");



CREATE INDEX "plan_categories_org_idx" ON "public"."plan_categories" USING "btree" ("org_id") WHERE (NOT "is_archived");



CREATE INDEX "plan_versions_plan_idx" ON "public"."plan_versions" USING "btree" ("plan_id");



CREATE INDEX "planning_views_created_by_idx" ON "public"."planning_views" USING "btree" ("created_by");



CREATE INDEX "planning_views_default_idx" ON "public"."planning_views" USING "btree" ("project_id", "is_shared") WHERE ("is_default" = true);



CREATE INDEX "planning_views_org_id_idx" ON "public"."planning_views" USING "btree" ("org_id");



CREATE INDEX "planning_views_project_id_idx" ON "public"."planning_views" USING "btree" ("project_id");



CREATE INDEX "plans_canvas_comments_canvas_idx" ON "public"."plans_canvas_comments" USING "btree" ("canvas_id");



CREATE INDEX "plans_canvas_project_idx" ON "public"."plans_canvas" USING "btree" ("project_id") WHERE ("statut" <> 'archive'::"text");



CREATE INDEX "plans_canvas_share_tokens_canvas_idx" ON "public"."plans_canvas_share_tokens" USING "btree" ("canvas_id") WHERE ("revoked_at" IS NULL);



CREATE INDEX "plans_canvas_versions_canvas_idx" ON "public"."plans_canvas_versions" USING "btree" ("canvas_id");



CREATE INDEX "plans_category_idx" ON "public"."plans" USING "btree" ("category_id") WHERE ("category_id" IS NOT NULL);



CREATE INDEX "plans_project_idx" ON "public"."plans" USING "btree" ("project_id") WHERE (NOT "is_archived");



CREATE INDEX "plans_share_tokens_active_idx" ON "public"."plans_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "plans_share_tokens_project_idx" ON "public"."plans_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "plans_share_tokens_token_idx" ON "public"."plans_share_tokens" USING "btree" ("token");



CREATE INDEX "project_share_tokens_active_idx" ON "public"."project_share_tokens" USING "btree" ("project_id", "created_at" DESC) WHERE ("revoked_at" IS NULL);



CREATE INDEX "project_share_tokens_project_idx" ON "public"."project_share_tokens" USING "btree" ("project_id");



CREATE UNIQUE INDEX "project_share_tokens_token_idx" ON "public"."project_share_tokens" USING "btree" ("token");



CREATE INDEX "projet_deroule_creneaux_lieu_id_idx" ON "public"."projet_deroule_creneaux" USING "btree" ("lieu_id") WHERE ("lieu_id" IS NOT NULL);



CREATE INDEX "projet_deroule_creneaux_source_creneau_id_idx" ON "public"."projet_deroule_creneaux" USING "btree" ("source_creneau_id") WHERE ("source_creneau_id" IS NOT NULL);



CREATE INDEX "projet_lieu_maps_project_idx" ON "public"."projet_lieu_maps" USING "btree" ("project_id") WHERE (NOT "is_archived");



CREATE INDEX "projet_lieu_overlays_map_idx" ON "public"."projet_lieu_overlays" USING "btree" ("map_id");



CREATE INDEX "projet_lieu_overlays_plan_idx" ON "public"."projet_lieu_overlays" USING "btree" ("plan_id") WHERE ("plan_id" IS NOT NULL);



CREATE INDEX "projet_lieu_pois_creneau_idx" ON "public"."projet_lieu_pois" USING "btree" ("creneau_id") WHERE ("creneau_id" IS NOT NULL);



CREATE INDEX "projet_lieu_pois_lane_idx" ON "public"."projet_lieu_pois" USING "btree" ("lane_id") WHERE ("lane_id" IS NOT NULL);



CREATE INDEX "projet_lieu_pois_map_idx" ON "public"."projet_lieu_pois" USING "btree" ("map_id") WHERE (NOT "is_archived");



CREATE INDEX "projet_livrable_config_project_idx" ON "public"."projet_livrable_config" USING "btree" ("project_id");



CREATE INDEX "projet_phases_project_dates_idx" ON "public"."projet_phases" USING "btree" ("project_id", "date_debut", "date_fin");



CREATE INDEX "projet_phases_project_idx" ON "public"."projet_phases" USING "btree" ("project_id");



CREATE INDEX "push_tokens_last_seen_idx" ON "public"."push_tokens" USING "btree" ("last_seen" DESC);



CREATE INDEX "push_tokens_user_id_idx" ON "public"."push_tokens" USING "btree" ("user_id");



CREATE OR REPLACE TRIGGER "aa_projet_session_membres_set_project_id_ins" BEFORE INSERT ON "public"."projet_session_membres" FOR EACH ROW EXECUTE FUNCTION "public"."projet_session_membres_set_project_id"();



CREATE OR REPLACE TRIGGER "aa_projet_session_membres_set_project_id_upd" BEFORE UPDATE OF "session_id" ON "public"."projet_session_membres" FOR EACH ROW EXECUTE FUNCTION "public"."projet_session_membres_set_project_id"();



CREATE OR REPLACE TRIGGER "budget_reel_updated_at" BEFORE UPDATE ON "public"."budget_reel" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "contacts_updated_at" BEFORE UPDATE ON "public"."contacts" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "creneau_membre_assigne" AFTER INSERT ON "public"."projet_deroule_creneau_membres" FOR EACH ROW EXECUTE FUNCTION "public"."trg_creneau_membre_assigne"();



CREATE OR REPLACE TRIGGER "creneau_update_notify" AFTER UPDATE ON "public"."projet_deroule_creneaux" FOR EACH ROW EXECUTE FUNCTION "public"."trg_creneau_update"();



CREATE OR REPLACE TRIGGER "devis_lots_updated_at" BEFORE UPDATE ON "public"."devis_lots" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "event_types_updated_at" BEFORE UPDATE ON "public"."event_types" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "events_updated_at" BEFORE UPDATE ON "public"."events" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "factures_updated_at" BEFORE UPDATE ON "public"."factures" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "jours_tournage_updated_at" BEFORE UPDATE ON "public"."jours_tournage" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "livrable_blocks_updated_at" BEFORE UPDATE ON "public"."livrable_blocks" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "livrable_etapes_updated_at" BEFORE UPDATE ON "public"."livrable_etapes" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "livrable_versions_updated_at" BEFORE UPDATE ON "public"."livrable_versions" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "livrables_updated_at" BEFORE UPDATE ON "public"."livrables" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "locations_updated_at" BEFORE UPDATE ON "public"."locations" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "materiel_bdd_updated_at" BEFORE UPDATE ON "public"."materiel_bdd" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "matos_blocks_updated_at" BEFORE UPDATE ON "public"."matos_blocks" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "matos_items_updated_at" BEFORE UPDATE ON "public"."matos_items" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "matos_version_loueur_infos_updated_at" BEFORE UPDATE ON "public"."matos_version_loueur_infos" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "matos_versions_updated_at" BEFORE UPDATE ON "public"."matos_versions" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "plan_categories_updated_at" BEFORE UPDATE ON "public"."plan_categories" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "planning_items_updated_at" BEFORE UPDATE ON "public"."planning_items" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "planning_phases_updated_at" BEFORE UPDATE ON "public"."planning_phases" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "planning_views_single_default" AFTER INSERT OR UPDATE OF "is_default", "is_shared", "project_id" ON "public"."planning_views" FOR EACH ROW EXECUTE FUNCTION "public"."planning_views_enforce_single_default"();



CREATE OR REPLACE TRIGGER "planning_views_updated_at" BEFORE UPDATE ON "public"."planning_views" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "plans_canvas_updated_at" BEFORE UPDATE ON "public"."plans_canvas" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "plans_seed_categories_on_org" AFTER INSERT ON "public"."organisations" FOR EACH ROW EXECUTE FUNCTION "public"."_plans_on_organisation_insert"();



CREATE OR REPLACE TRIGGER "plans_updated_at" BEFORE UPDATE ON "public"."plans" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projects_guard_admin_cols_trg" BEFORE UPDATE ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."projects_guard_admin_cols"();



CREATE OR REPLACE TRIGGER "projects_updated_at" BEFORE UPDATE ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_lieu_maps_updated_at" BEFORE UPDATE ON "public"."projet_lieu_maps" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_lieu_overlays_updated_at" BEFORE UPDATE ON "public"."projet_lieu_overlays" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_lieu_pois_updated_at" BEFORE UPDATE ON "public"."projet_lieu_pois" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_livrable_config_updated_at" BEFORE UPDATE ON "public"."projet_livrable_config" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_membres_updated_at" BEFORE UPDATE ON "public"."projet_membres" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "projet_phases_updated_at" BEFORE UPDATE ON "public"."projet_phases" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "touch_musique_berceau_trg" BEFORE UPDATE ON "public"."projet_musique_berceaux" FOR EACH ROW EXECUTE FUNCTION "public"."touch_musique_berceau"();



CREATE OR REPLACE TRIGGER "touch_projet_contenus_trg" BEFORE UPDATE ON "public"."projet_contenus" FOR EACH ROW EXECUTE FUNCTION "public"."touch_projet_contenus"();



CREATE OR REPLACE TRIGGER "trg_auto_attach_creator" AFTER INSERT ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."auto_attach_creator_to_project"();



CREATE OR REPLACE TRIGGER "trg_devis_audit" AFTER UPDATE ON "public"."devis" FOR EACH ROW EXECUTE FUNCTION "public"."devis_log_change"();



CREATE OR REPLACE TRIGGER "trg_devis_cat_audit" AFTER INSERT OR DELETE OR UPDATE ON "public"."devis_categories" FOR EACH ROW EXECUTE FUNCTION "public"."devis_log_change"();



CREATE OR REPLACE TRIGGER "trg_devis_lines_audit" AFTER INSERT OR DELETE OR UPDATE ON "public"."devis_lines" FOR EACH ROW EXECUTE FUNCTION "public"."devis_log_change"();



CREATE OR REPLACE TRIGGER "trg_devis_status_dates" BEFORE UPDATE ON "public"."devis" FOR EACH ROW EXECUTE FUNCTION "public"."devis_stamp_status_dates"();



CREATE OR REPLACE TRIGGER "trg_embauche_fiche_notifier" AFTER INSERT ON "public"."embauche_fiches" FOR EACH ROW EXECUTE FUNCTION "public"."_embauche_fiche_notifier"();



CREATE OR REPLACE TRIGGER "trg_embauche_seed_cout" AFTER INSERT ON "public"."embauches" FOR EACH ROW EXECUTE FUNCTION "public"."embauche_seed_cout"();



CREATE OR REPLACE TRIGGER "trg_feedback_comments_updated_at" BEFORE UPDATE ON "public"."feedback_comments" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_feedback_tickets_updated_at" BEFORE UPDATE ON "public"."feedback_tickets" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_logi_heb_membres_updated" BEFORE UPDATE ON "public"."projet_logistique_hebergement_membres" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_logi_hebergements_updated" BEFORE UPDATE ON "public"."projet_logistique_hebergements" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_logi_trajets_updated" BEFORE UPDATE ON "public"."projet_logistique_trajets" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_logistique_v0_entries_updated_at" BEFORE UPDATE ON "public"."projet_logistique_v0_entries" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_logistique_v0_global_updated_at" BEFORE UPDATE ON "public"."projet_logistique_v0_global" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_moodboard_cards_updated_at" BEFORE UPDATE ON "public"."projet_moodboard_cards" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_moodboard_comments_updated_at" BEFORE UPDATE ON "public"."projet_moodboard_comments" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_moodboard_sections_updated_at" BEFORE UPDATE ON "public"."projet_moodboard_sections" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_musique_comments_updated_at" BEFORE UPDATE ON "public"."projet_musique_comments" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_musique_livrable_link_updated_at" BEFORE UPDATE ON "public"."projet_musique_livrable_link" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_musique_notes_updated_at" BEFORE UPDATE ON "public"."projet_musique_notes" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_musique_propositions_updated_at" BEFORE UPDATE ON "public"."projet_musique_propositions" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_notify_devis_modified" AFTER INSERT ON "public"."devis_audit" FOR EACH ROW EXECUTE FUNCTION "public"."notify_devis_modified"();



CREATE OR REPLACE TRIGGER "trg_notify_musique_autor_rp" AFTER INSERT ON "public"."projet_musique_autorisation_events" FOR EACH ROW EXECUTE FUNCTION "public"."notify_musique_autor_rp"();



CREATE OR REPLACE TRIGGER "trg_projet_artistes_updated_at" BEFORE UPDATE ON "public"."projet_artistes" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_projet_deroule_creneaux_auto_sort_order" BEFORE INSERT ON "public"."projet_deroule_creneaux" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"();



CREATE OR REPLACE TRIGGER "trg_projet_deroule_creneaux_check_lane_ins" BEFORE INSERT ON "public"."projet_deroule_creneaux" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"();



CREATE OR REPLACE TRIGGER "trg_projet_deroule_creneaux_check_lane_upd" BEFORE UPDATE OF "lane_id", "deroule_id" ON "public"."projet_deroule_creneaux" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"();



CREATE OR REPLACE TRIGGER "trg_projet_deroule_creneaux_touch_updated_at" BEFORE UPDATE ON "public"."projet_deroule_creneaux" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroules_touch_updated_at"();



CREATE OR REPLACE TRIGGER "trg_projet_deroule_lanes_touch_updated_at" BEFORE UPDATE ON "public"."projet_deroule_lanes" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroules_touch_updated_at"();



CREATE OR REPLACE TRIGGER "trg_projet_deroules_touch_updated_at" BEFORE UPDATE ON "public"."projet_deroules" FOR EACH ROW EXECUTE FUNCTION "public"."projet_deroules_touch_updated_at"();



CREATE OR REPLACE TRIGGER "trg_projet_session_membres_same_project_ins" BEFORE INSERT ON "public"."projet_session_membres" FOR EACH ROW EXECUTE FUNCTION "public"."projet_session_membres_check_same_project"();



CREATE OR REPLACE TRIGGER "trg_projet_session_membres_same_project_upd" BEFORE UPDATE OF "session_id", "membre_id" ON "public"."projet_session_membres" FOR EACH ROW EXECUTE FUNCTION "public"."projet_session_membres_check_same_project"();



CREATE OR REPLACE TRIGGER "trg_projet_session_membres_updated_at" BEFORE UPDATE ON "public"."projet_session_membres" FOR EACH ROW EXECUTE FUNCTION "public"."projet_session_membres_touch_updated_at"();



CREATE OR REPLACE TRIGGER "trg_projet_sessions_auto_sort_order" BEFORE INSERT ON "public"."projet_sessions" FOR EACH ROW EXECUTE FUNCTION "public"."projet_sessions_auto_sort_order"();



CREATE OR REPLACE TRIGGER "trg_projet_sessions_updated_at" BEFORE UPDATE ON "public"."projet_sessions" FOR EACH ROW EXECUTE FUNCTION "public"."projet_sessions_touch_updated_at"();



CREATE OR REPLACE TRIGGER "trg_touch_embauche_couts" BEFORE UPDATE ON "public"."embauche_couts" FOR EACH ROW EXECUTE FUNCTION "public"."touch_embauches"();



CREATE OR REPLACE TRIGGER "trg_touch_embauche_dossiers" BEFORE UPDATE ON "public"."embauche_dossiers" FOR EACH ROW EXECUTE FUNCTION "public"."touch_embauches"();



CREATE OR REPLACE TRIGGER "trg_touch_embauche_params" BEFORE UPDATE ON "public"."embauche_params" FOR EACH ROW EXECUTE FUNCTION "public"."touch_embauches"();



CREATE OR REPLACE TRIGGER "trg_touch_embauches" BEFORE UPDATE ON "public"."embauches" FOR EACH ROW EXECUTE FUNCTION "public"."touch_embauches"();



ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."budget_reel"
    ADD CONSTRAINT "budget_reel_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."budget_reel"
    ADD CONSTRAINT "budget_reel_devis_line_id_fkey" FOREIGN KEY ("devis_line_id") REFERENCES "public"."devis_lines"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."budget_reel"
    ADD CONSTRAINT "budget_reel_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."budget_reel"
    ADD CONSTRAINT "budget_reel_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."call_sheet_lignes"
    ADD CONSTRAINT "call_sheet_lignes_call_sheet_id_fkey" FOREIGN KEY ("call_sheet_id") REFERENCES "public"."call_sheets"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."call_sheet_lignes"
    ADD CONSTRAINT "call_sheet_lignes_projet_membre_id_fkey" FOREIGN KEY ("projet_membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."call_sheets"
    ADD CONSTRAINT "call_sheets_jour_tournage_id_fkey" FOREIGN KEY ("jour_tournage_id") REFERENCES "public"."jours_tournage"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."call_sheets"
    ADD CONSTRAINT "call_sheets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."contacts"
    ADD CONSTRAINT "contacts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."contacts"
    ADD CONSTRAINT "contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."contenus_share_tokens"
    ADD CONSTRAINT "contenus_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."contenus_share_tokens"
    ADD CONSTRAINT "contenus_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."cotisation_config"
    ADD CONSTRAINT "cotisation_config_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."crew_members"
    ADD CONSTRAINT "crew_members_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."deroule_share_tokens"
    ADD CONSTRAINT "deroule_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."deroule_share_tokens"
    ADD CONSTRAINT "deroule_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_audit"
    ADD CONSTRAINT "devis_audit_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."devis_audit"
    ADD CONSTRAINT "devis_audit_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_audit_seen"
    ADD CONSTRAINT "devis_audit_seen_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_audit_seen"
    ADD CONSTRAINT "devis_audit_seen_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_categories"
    ADD CONSTRAINT "devis_categories_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."devis_ligne_membres"
    ADD CONSTRAINT "devis_ligne_membres_devis_line_id_fkey" FOREIGN KEY ("devis_line_id") REFERENCES "public"."devis_lines"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_ligne_membres"
    ADD CONSTRAINT "devis_ligne_membres_projet_membre_id_fkey" FOREIGN KEY ("projet_membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_lines"
    ADD CONSTRAINT "devis_lines_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."devis_categories"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."devis_lines"
    ADD CONSTRAINT "devis_lines_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_lines"
    ADD CONSTRAINT "devis_lines_fournisseur_id_fkey" FOREIGN KEY ("fournisseur_id") REFERENCES "public"."fournisseurs"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_lots"
    ADD CONSTRAINT "devis_lots_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis_public_events"
    ADD CONSTRAINT "devis_public_events_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."devis"
    ADD CONSTRAINT "devis_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."devis_signatures"
    ADD CONSTRAINT "devis_signatures_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_couts"
    ADD CONSTRAINT "embauche_couts_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_dossiers"
    ADD CONSTRAINT "embauche_dossiers_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_dossiers"
    ADD CONSTRAINT "embauche_dossiers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_dossiers"
    ADD CONSTRAINT "embauche_dossiers_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_dossiers"
    ADD CONSTRAINT "embauche_dossiers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "public"."embauche_dossiers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_fiche_tokens"
    ADD CONSTRAINT "embauche_fiche_tokens_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "public"."embauche_dossiers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "public"."embauche_fiche_tokens"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_fiches"
    ADD CONSTRAINT "embauche_fiches_traite_par_fkey" FOREIGN KEY ("traite_par") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauche_frais"
    ADD CONSTRAINT "embauche_frais_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_jours"
    ADD CONSTRAINT "embauche_jours_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_majorations"
    ADD CONSTRAINT "embauche_majorations_embauche_id_fkey" FOREIGN KEY ("embauche_id") REFERENCES "public"."embauches"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauche_params"
    ADD CONSTRAINT "embauche_params_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."embauches"
    ADD CONSTRAINT "embauches_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."embauches"
    ADD CONSTRAINT "embauches_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "public"."embauche_dossiers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."equipe_share_tokens"
    ADD CONSTRAINT "equipe_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."equipe_share_tokens"
    ADD CONSTRAINT "equipe_share_tokens_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."equipe_share_tokens"
    ADD CONSTRAINT "equipe_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_devis_lines"
    ADD CONSTRAINT "event_devis_lines_devis_line_id_fkey" FOREIGN KEY ("devis_line_id") REFERENCES "public"."devis_lines"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_devis_lines"
    ADD CONSTRAINT "event_devis_lines_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_crew_member_id_fkey" FOREIGN KEY ("crew_member_id") REFERENCES "public"."crew_members"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_members"
    ADD CONSTRAINT "event_members_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."event_types"
    ADD CONSTRAINT "event_types_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_livrable_etape_id_fkey" FOREIGN KEY ("livrable_etape_id") REFERENCES "public"."livrable_etapes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_projet_phase_id_fkey" FOREIGN KEY ("projet_phase_id") REFERENCES "public"."projet_phases"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."events"
    ADD CONSTRAINT "events_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "public"."event_types"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."factures"
    ADD CONSTRAINT "factures_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."factures"
    ADD CONSTRAINT "factures_devis_id_fkey" FOREIGN KEY ("devis_id") REFERENCES "public"."devis"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."factures"
    ADD CONSTRAINT "factures_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."factures"
    ADD CONSTRAINT "factures_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."feedback_attachments"
    ADD CONSTRAINT "feedback_attachments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."feedback_tickets"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."feedback_attachments"
    ADD CONSTRAINT "feedback_attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."feedback_comments"
    ADD CONSTRAINT "feedback_comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."feedback_tickets"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."feedback_comments"
    ADD CONSTRAINT "feedback_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."feedback_tickets"
    ADD CONSTRAINT "feedback_tickets_duplicate_of_fkey" FOREIGN KEY ("duplicate_of") REFERENCES "public"."feedback_tickets"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."feedback_tickets"
    ADD CONSTRAINT "feedback_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."fournisseurs"
    ADD CONSTRAINT "fournisseurs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ical_tokens"
    ADD CONSTRAINT "ical_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."invitations_log"
    ADD CONSTRAINT "invitations_log_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."invitations_log"
    ADD CONSTRAINT "invitations_log_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."invitations_log"
    ADD CONSTRAINT "invitations_log_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."jours_tournage"
    ADD CONSTRAINT "jours_tournage_phase_id_fkey" FOREIGN KEY ("phase_id") REFERENCES "public"."planning_phases"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."jours_tournage"
    ADD CONSTRAINT "jours_tournage_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrable_blocks"
    ADD CONSTRAINT "livrable_blocks_devis_lot_id_fkey" FOREIGN KEY ("devis_lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrable_blocks"
    ADD CONSTRAINT "livrable_blocks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrable_etapes"
    ADD CONSTRAINT "livrable_etapes_assignee_profile_id_fkey" FOREIGN KEY ("assignee_profile_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrable_etapes"
    ADD CONSTRAINT "livrable_etapes_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrable_etapes"
    ADD CONSTRAINT "livrable_etapes_event_type_id_fkey" FOREIGN KEY ("event_type_id") REFERENCES "public"."event_types"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrable_share_tokens"
    ADD CONSTRAINT "livrable_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrable_share_tokens"
    ADD CONSTRAINT "livrable_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrable_versions"
    ADD CONSTRAINT "livrable_versions_livrable_id_fkey" FOREIGN KEY ("livrable_id") REFERENCES "public"."livrables"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrable_versions"
    ADD CONSTRAINT "livrable_versions_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_assignee_profile_id_fkey" FOREIGN KEY ("assignee_profile_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "public"."livrable_blocks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_devis_lot_id_fkey" FOREIGN KEY ("devis_lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."livrables"
    ADD CONSTRAINT "livrables_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."locations"
    ADD CONSTRAINT "locations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."logistique_share_tokens"
    ADD CONSTRAINT "logistique_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."logistique_share_tokens"
    ADD CONSTRAINT "logistique_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."materiel_bdd"
    ADD CONSTRAINT "materiel_bdd_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."materiel_bdd"
    ADD CONSTRAINT "materiel_bdd_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_blocks"
    ADD CONSTRAINT "matos_blocks_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_check_tokens"
    ADD CONSTRAINT "matos_check_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_check_tokens"
    ADD CONSTRAINT "matos_check_tokens_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_comments"
    ADD CONSTRAINT "matos_item_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_item_comments"
    ADD CONSTRAINT "matos_item_comments_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "public"."matos_blocks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_comments"
    ADD CONSTRAINT "matos_item_comments_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."matos_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_loueurs"
    ADD CONSTRAINT "matos_item_loueurs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."matos_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_loueurs"
    ADD CONSTRAINT "matos_item_loueurs_loueur_id_fkey" FOREIGN KEY ("loueur_id") REFERENCES "public"."fournisseurs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "public"."matos_blocks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."matos_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_item_photos"
    ADD CONSTRAINT "matos_item_photos_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "public"."matos_blocks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_materiel_bdd_id_fkey" FOREIGN KEY ("materiel_bdd_id") REFERENCES "public"."materiel_bdd"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_post_check_by_fkey" FOREIGN KEY ("post_check_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_pre_check_by_fkey" FOREIGN KEY ("pre_check_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_prod_check_by_fkey" FOREIGN KEY ("prod_check_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_items"
    ADD CONSTRAINT "matos_items_removed_by_fkey" FOREIGN KEY ("removed_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_list_templates"
    ADD CONSTRAINT "matos_list_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_list_templates"
    ADD CONSTRAINT "matos_list_templates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_listes"
    ADD CONSTRAINT "matos_listes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_listes"
    ADD CONSTRAINT "matos_listes_devis_lot_id_fkey" FOREIGN KEY ("devis_lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_listes"
    ADD CONSTRAINT "matos_listes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_matos_liste_id_fkey" FOREIGN KEY ("matos_liste_id") REFERENCES "public"."matos_listes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_share_tokens"
    ADD CONSTRAINT "matos_share_tokens_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_version_attachments"
    ADD CONSTRAINT "matos_version_attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_version_attachments"
    ADD CONSTRAINT "matos_version_attachments_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_version_loueur_infos"
    ADD CONSTRAINT "matos_version_loueur_infos_loueur_id_fkey" FOREIGN KEY ("loueur_id") REFERENCES "public"."fournisseurs"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_version_loueur_infos"
    ADD CONSTRAINT "matos_version_loueur_infos_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_version_loueur_infos"
    ADD CONSTRAINT "matos_version_loueur_infos_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "public"."matos_versions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_matos_liste_id_fkey" FOREIGN KEY ("matos_liste_id") REFERENCES "public"."matos_listes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."matos_versions"
    ADD CONSTRAINT "matos_versions_rendu_closed_by_fkey" FOREIGN KEY ("rendu_closed_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."metier_template_permissions"
    ADD CONSTRAINT "metier_template_permissions_outil_key_fkey" FOREIGN KEY ("outil_key") REFERENCES "public"."outils_catalogue"("key") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."metier_template_permissions"
    ADD CONSTRAINT "metier_template_permissions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "public"."metiers_template"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."metiers_template"
    ADD CONSTRAINT "metiers_template_base_template_id_fkey" FOREIGN KEY ("base_template_id") REFERENCES "public"."metiers_template"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."metiers_template"
    ADD CONSTRAINT "metiers_template_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."musique_autor_share_tokens"
    ADD CONSTRAINT "musique_autor_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."musique_autor_share_tokens"
    ADD CONSTRAINT "musique_autor_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."notifications"
    ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."org_settings"
    ADD CONSTRAINT "org_settings_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plan_categories"
    ADD CONSTRAINT "plan_categories_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plan_versions"
    ADD CONSTRAINT "plan_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plan_versions"
    ADD CONSTRAINT "plan_versions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."planning_items"
    ADD CONSTRAINT "planning_items_phase_id_fkey" FOREIGN KEY ("phase_id") REFERENCES "public"."planning_phases"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."planning_items"
    ADD CONSTRAINT "planning_items_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."planning_items"
    ADD CONSTRAINT "planning_items_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "public"."projet_membres"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."planning_phases"
    ADD CONSTRAINT "planning_phases_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."planning_views"
    ADD CONSTRAINT "planning_views_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."planning_views"
    ADD CONSTRAINT "planning_views_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."planning_views"
    ADD CONSTRAINT "planning_views_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."plan_categories"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas_comments"
    ADD CONSTRAINT "plans_canvas_comments_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas_comments"
    ADD CONSTRAINT "plans_canvas_comments_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "public"."plans_canvas"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas_comments"
    ADD CONSTRAINT "plans_canvas_comments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "public"."plans_canvas_comments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_fond_id_fkey" FOREIGN KEY ("fond_id") REFERENCES "public"."plans"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas_share_tokens"
    ADD CONSTRAINT "plans_canvas_share_tokens_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "public"."plans_canvas"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas_share_tokens"
    ADD CONSTRAINT "plans_canvas_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas"
    ADD CONSTRAINT "plans_canvas_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_canvas_versions"
    ADD CONSTRAINT "plans_canvas_versions_canvas_id_fkey" FOREIGN KEY ("canvas_id") REFERENCES "public"."plans_canvas"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_canvas_versions"
    ADD CONSTRAINT "plans_canvas_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans"
    ADD CONSTRAINT "plans_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."plan_categories"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans"
    ADD CONSTRAINT "plans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans"
    ADD CONSTRAINT "plans_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans_share_tokens"
    ADD CONSTRAINT "plans_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."plans_share_tokens"
    ADD CONSTRAINT "plans_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."plans"
    ADD CONSTRAINT "plans_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."produits_bdd"
    ADD CONSTRAINT "produits_bdd_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."project_access"
    ADD CONSTRAINT "project_access_added_by_fkey" FOREIGN KEY ("added_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."project_access"
    ADD CONSTRAINT "project_access_metier_template_id_fkey" FOREIGN KEY ("metier_template_id") REFERENCES "public"."metiers_template"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."project_access_permissions"
    ADD CONSTRAINT "project_access_permissions_outil_key_fkey" FOREIGN KEY ("outil_key") REFERENCES "public"."outils_catalogue"("key") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_access_permissions"
    ADD CONSTRAINT "project_access_permissions_user_id_project_id_fkey" FOREIGN KEY ("user_id", "project_id") REFERENCES "public"."project_access"("user_id", "project_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_access"
    ADD CONSTRAINT "project_access_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_access"
    ADD CONSTRAINT "project_access_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."project_share_tokens"
    ADD CONSTRAINT "project_share_tokens_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."project_share_tokens"
    ADD CONSTRAINT "project_share_tokens_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_chef_projet_id_fkey" FOREIGN KEY ("chef_projet_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id");



ALTER TABLE ONLY "public"."projet_artistes"
    ADD CONSTRAINT "projet_artistes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_artistes"
    ADD CONSTRAINT "projet_artistes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_contenu_events"
    ADD CONSTRAINT "projet_contenu_events_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_contenu_events"
    ADD CONSTRAINT "projet_contenu_events_contenu_id_fkey" FOREIGN KEY ("contenu_id") REFERENCES "public"."projet_contenus"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_contenu_events"
    ADD CONSTRAINT "projet_contenu_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_contenu_refs"
    ADD CONSTRAINT "projet_contenu_refs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_contenus"
    ADD CONSTRAINT "projet_contenus_artiste_id_fkey" FOREIGN KEY ("artiste_id") REFERENCES "public"."projet_artistes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_contenus"
    ADD CONSTRAINT "projet_contenus_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_contenus"
    ADD CONSTRAINT "projet_contenus_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_creneau_membres"
    ADD CONSTRAINT "projet_deroule_creneau_membres_creneau_id_fkey" FOREIGN KEY ("creneau_id") REFERENCES "public"."projet_deroule_creneaux"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_deroule_creneau_membres"
    ADD CONSTRAINT "projet_deroule_creneau_membres_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_artiste_id_fkey" FOREIGN KEY ("artiste_id") REFERENCES "public"."projet_artistes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_deroule_id_fkey" FOREIGN KEY ("deroule_id") REFERENCES "public"."projet_deroules"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_lane_id_fkey" FOREIGN KEY ("lane_id") REFERENCES "public"."projet_deroule_lanes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_lieu_id_fkey" FOREIGN KEY ("lieu_id") REFERENCES "public"."projet_lieu_pois"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_creneaux"
    ADD CONSTRAINT "projet_deroule_creneaux_source_creneau_id_fkey" FOREIGN KEY ("source_creneau_id") REFERENCES "public"."projet_deroule_creneaux"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroule_lanes"
    ADD CONSTRAINT "projet_deroule_lanes_deroule_id_fkey" FOREIGN KEY ("deroule_id") REFERENCES "public"."projet_deroules"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_deroule_lanes"
    ADD CONSTRAINT "projet_deroule_lanes_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroules"
    ADD CONSTRAINT "projet_deroules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_deroules"
    ADD CONSTRAINT "projet_deroules_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_maps"
    ADD CONSTRAINT "projet_lieu_maps_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_maps"
    ADD CONSTRAINT "projet_lieu_maps_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_maps"
    ADD CONSTRAINT "projet_lieu_maps_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "public"."projet_lieu_maps"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_overlays"
    ADD CONSTRAINT "projet_lieu_overlays_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_creneau_id_fkey" FOREIGN KEY ("creneau_id") REFERENCES "public"."projet_deroule_creneaux"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_deroule_id_fkey" FOREIGN KEY ("deroule_id") REFERENCES "public"."projet_deroules"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_lane_id_fkey" FOREIGN KEY ("lane_id") REFERENCES "public"."projet_deroule_lanes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_map_id_fkey" FOREIGN KEY ("map_id") REFERENCES "public"."projet_lieu_maps"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_lieu_pois"
    ADD CONSTRAINT "projet_lieu_pois_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_livrable_config"
    ADD CONSTRAINT "projet_livrable_config_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_livrable_config"
    ADD CONSTRAINT "projet_livrable_config_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_docs"
    ADD CONSTRAINT "projet_logistique_docs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_hebergement_membres"
    ADD CONSTRAINT "projet_logistique_hebergement_membres_hebergement_id_fkey" FOREIGN KEY ("hebergement_id") REFERENCES "public"."projet_logistique_hebergements"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_hebergement_membres"
    ADD CONSTRAINT "projet_logistique_hebergement_membres_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_hebergement_membres"
    ADD CONSTRAINT "projet_logistique_hebergement_membres_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_hebergements"
    ADD CONSTRAINT "projet_logistique_hebergements_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_nuits"
    ADD CONSTRAINT "projet_logistique_nuits_hebergement_id_fkey" FOREIGN KEY ("hebergement_id") REFERENCES "public"."projet_logistique_hebergements"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_nuits"
    ADD CONSTRAINT "projet_logistique_nuits_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_nuits"
    ADD CONSTRAINT "projet_logistique_nuits_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_repas"
    ADD CONSTRAINT "projet_logistique_repas_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_repas"
    ADD CONSTRAINT "projet_logistique_repas_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_trajets"
    ADD CONSTRAINT "projet_logistique_trajets_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_trajets"
    ADD CONSTRAINT "projet_logistique_trajets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_v0_documents"
    ADD CONSTRAINT "projet_logistique_v0_documents_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "public"."projet_logistique_v0_entries"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_v0_documents"
    ADD CONSTRAINT "projet_logistique_v0_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_v0_entries"
    ADD CONSTRAINT "projet_logistique_v0_entries_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_v0_entries"
    ADD CONSTRAINT "projet_logistique_v0_entries_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_v0_entries"
    ADD CONSTRAINT "projet_logistique_v0_entries_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_v0_global"
    ADD CONSTRAINT "projet_logistique_v0_global_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_v0_global_documents"
    ADD CONSTRAINT "projet_logistique_v0_global_documents_global_id_fkey" FOREIGN KEY ("global_id") REFERENCES "public"."projet_logistique_v0_global"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_logistique_v0_global_documents"
    ADD CONSTRAINT "projet_logistique_v0_global_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_logistique_v0_global"
    ADD CONSTRAINT "projet_logistique_v0_global_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_devis_line_id_fkey" FOREIGN KEY ("devis_line_id") REFERENCES "public"."devis_lines"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "public"."devis_lots"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_parent_membre_id_fkey" FOREIGN KEY ("parent_membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_membres"
    ADD CONSTRAINT "projet_membres_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_cards"
    ADD CONSTRAINT "projet_moodboard_cards_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_moodboard_cards"
    ADD CONSTRAINT "projet_moodboard_cards_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "public"."projet_moodboard_sections"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_comments"
    ADD CONSTRAINT "projet_moodboard_comments_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."projet_moodboard_cards"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_comments"
    ADD CONSTRAINT "projet_moodboard_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_moodboard_reactions"
    ADD CONSTRAINT "projet_moodboard_reactions_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."projet_moodboard_cards"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_reactions"
    ADD CONSTRAINT "projet_moodboard_reactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_sections"
    ADD CONSTRAINT "projet_moodboard_sections_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_tags"
    ADD CONSTRAINT "projet_moodboard_tags_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."projet_moodboard_cards"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_moodboard_tags"
    ADD CONSTRAINT "projet_moodboard_tags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_autorisation_events"
    ADD CONSTRAINT "projet_musique_autorisation_events_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_autorisation_events"
    ADD CONSTRAINT "projet_musique_autorisation_events_autorisation_id_fkey" FOREIGN KEY ("autorisation_id") REFERENCES "public"."projet_musique_autorisations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_autorisation_events"
    ADD CONSTRAINT "projet_musique_autorisation_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_autorisations"
    ADD CONSTRAINT "projet_musique_autorisations_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "public"."projet_musique_livrable_link"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_autorisations"
    ADD CONSTRAINT "projet_musique_autorisations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_autorisations"
    ADD CONSTRAINT "projet_musique_autorisations_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_berceau_blocs"
    ADD CONSTRAINT "projet_musique_berceau_blocs_berceau_id_fkey" FOREIGN KEY ("berceau_id") REFERENCES "public"."projet_musique_berceaux"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_berceau_blocs"
    ADD CONSTRAINT "projet_musique_berceau_blocs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_berceau_blocs"
    ADD CONSTRAINT "projet_musique_berceau_blocs_proposition_id_fkey" FOREIGN KEY ("proposition_id") REFERENCES "public"."projet_musique_propositions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_berceaux"
    ADD CONSTRAINT "projet_musique_berceaux_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_berceaux"
    ADD CONSTRAINT "projet_musique_berceaux_livrable_id_fkey" FOREIGN KEY ("livrable_id") REFERENCES "public"."livrables"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_berceaux"
    ADD CONSTRAINT "projet_musique_berceaux_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_comments"
    ADD CONSTRAINT "projet_musique_comments_proposition_id_fkey" FOREIGN KEY ("proposition_id") REFERENCES "public"."projet_musique_propositions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_comments"
    ADD CONSTRAINT "projet_musique_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_livrable_link"
    ADD CONSTRAINT "projet_musique_livrable_link_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_livrable_link"
    ADD CONSTRAINT "projet_musique_livrable_link_livrable_id_fkey" FOREIGN KEY ("livrable_id") REFERENCES "public"."livrables"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_livrable_link"
    ADD CONSTRAINT "projet_musique_livrable_link_proposition_id_fkey" FOREIGN KEY ("proposition_id") REFERENCES "public"."projet_musique_propositions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_notes"
    ADD CONSTRAINT "projet_musique_notes_proposition_id_fkey" FOREIGN KEY ("proposition_id") REFERENCES "public"."projet_musique_propositions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_notes"
    ADD CONSTRAINT "projet_musique_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_propositions"
    ADD CONSTRAINT "projet_musique_propositions_artiste_id_fkey" FOREIGN KEY ("artiste_id") REFERENCES "public"."projet_artistes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_propositions"
    ADD CONSTRAINT "projet_musique_propositions_audio_uploaded_by_fkey" FOREIGN KEY ("audio_uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_propositions"
    ADD CONSTRAINT "projet_musique_propositions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_propositions"
    ADD CONSTRAINT "projet_musique_propositions_proposer_id_fkey" FOREIGN KEY ("proposer_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_musique_tags"
    ADD CONSTRAINT "projet_musique_tags_proposition_id_fkey" FOREIGN KEY ("proposition_id") REFERENCES "public"."projet_musique_propositions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_musique_tags"
    ADD CONSTRAINT "projet_musique_tags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_phases"
    ADD CONSTRAINT "projet_phases_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."projet_phases"
    ADD CONSTRAINT "projet_phases_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_session_membres"
    ADD CONSTRAINT "projet_session_membres_membre_id_fkey" FOREIGN KEY ("membre_id") REFERENCES "public"."projet_membres"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_session_membres"
    ADD CONSTRAINT "projet_session_membres_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_session_membres"
    ADD CONSTRAINT "projet_session_membres_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."projet_sessions"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."projet_sessions"
    ADD CONSTRAINT "projet_sessions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."push_tokens"
    ADD CONSTRAINT "push_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_settings"
    ADD CONSTRAINT "user_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Lecture publique minimas" ON "public"."minimas_convention" FOR SELECT USING (true);



CREATE POLICY "Modif admin minimas" ON "public"."minimas_convention" USING (("auth"."role"() = 'authenticated'::"text"));



ALTER TABLE "public"."app_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "app_settings_read" ON "public"."app_settings" FOR SELECT USING (true);



ALTER TABLE "public"."budget_reel" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "budget_reel_scoped_read" ON "public"."budget_reel" FOR SELECT USING ("public"."can_read_outil"("project_id", 'budget'::"text"));



CREATE POLICY "budget_reel_scoped_write" ON "public"."budget_reel" USING ("public"."can_edit_outil"("project_id", 'budget'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'budget'::"text"));



ALTER TABLE "public"."call_sheet_lignes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "call_sheet_lignes_scoped_read" ON "public"."call_sheet_lignes" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."call_sheets" "cs"
  WHERE (("cs"."id" = "call_sheet_lignes"."call_sheet_id") AND "public"."can_read_outil"("cs"."project_id", 'callsheet'::"text")))));



CREATE POLICY "call_sheet_lignes_scoped_write" ON "public"."call_sheet_lignes" USING ((EXISTS ( SELECT 1
   FROM "public"."call_sheets" "cs"
  WHERE (("cs"."id" = "call_sheet_lignes"."call_sheet_id") AND "public"."can_edit_outil"("cs"."project_id", 'callsheet'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."call_sheets" "cs"
  WHERE (("cs"."id" = "call_sheet_lignes"."call_sheet_id") AND "public"."can_edit_outil"("cs"."project_id", 'callsheet'::"text")))));



ALTER TABLE "public"."call_sheets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "call_sheets_scoped_read" ON "public"."call_sheets" FOR SELECT USING ("public"."can_read_outil"("project_id", 'callsheet'::"text"));



CREATE POLICY "call_sheets_scoped_write" ON "public"."call_sheets" USING ("public"."can_edit_outil"("project_id", 'callsheet'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'callsheet'::"text"));



ALTER TABLE "public"."clients" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "clients_scoped_read" ON "public"."clients" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "clients_scoped_write" ON "public"."clients" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"])))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"]))));



ALTER TABLE "public"."contacts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "contacts_scoped_read" ON "public"."contacts" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "contacts_scoped_write" ON "public"."contacts" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"]))))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])))));



ALTER TABLE "public"."contenus_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "contenus_share_tokens_org" ON "public"."contenus_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



CREATE POLICY "cotis_delete" ON "public"."cotisation_config" FOR DELETE USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "cotis_insert" ON "public"."cotisation_config" FOR INSERT WITH CHECK (("auth"."uid"() IS NOT NULL));



CREATE POLICY "cotis_select" ON "public"."cotisation_config" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "cotis_update" ON "public"."cotisation_config" FOR UPDATE USING (("org_id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."cotisation_config" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."deroule_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deroule_share_tokens_org" ON "public"."deroule_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."devis" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."devis_audit" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_audit_read" ON "public"."devis_audit" FOR SELECT USING (("devis_id" IN ( SELECT "d"."id"
   FROM ("public"."devis" "d"
     JOIN "public"."projects" "p" ON (("d"."project_id" = "p"."id")))
  WHERE ("p"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."devis_audit_seen" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_audit_seen_insert" ON "public"."devis_audit_seen" FOR INSERT WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "devis_audit_seen_select" ON "public"."devis_audit_seen" FOR SELECT USING (("user_id" = "auth"."uid"()));



CREATE POLICY "devis_audit_seen_update" ON "public"."devis_audit_seen" FOR UPDATE USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "devis_cat_scoped_read" ON "public"."devis_categories" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_categories"."devis_id") AND ("public"."can_read_outil"("d"."project_id", 'devis'::"text") OR "public"."can_read_outil"("d"."project_id", 'budget'::"text") OR "public"."can_read_outil"("d"."project_id", 'equipe'::"text"))))));



CREATE POLICY "devis_cat_scoped_write" ON "public"."devis_categories" USING ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_categories"."devis_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_categories"."devis_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text")))));



ALTER TABLE "public"."devis_categories" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."devis_ligne_membres" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."devis_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_lines_scoped_read" ON "public"."devis_lines" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_lines"."devis_id") AND ("public"."can_read_outil"("d"."project_id", 'devis'::"text") OR "public"."can_read_outil"("d"."project_id", 'budget'::"text") OR "public"."can_read_outil"("d"."project_id", 'equipe'::"text"))))));



CREATE POLICY "devis_lines_scoped_write" ON "public"."devis_lines" USING ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_lines"."devis_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."devis" "d"
  WHERE (("d"."id" = "devis_lines"."devis_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text")))));



ALTER TABLE "public"."devis_lots" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_lots_scoped_read" ON "public"."devis_lots" FOR SELECT USING (("public"."can_read_outil"("project_id", 'devis'::"text") OR "public"."can_read_outil"("project_id", 'budget'::"text") OR "public"."can_read_outil"("project_id", 'equipe'::"text")));



CREATE POLICY "devis_lots_scoped_write" ON "public"."devis_lots" USING ("public"."can_edit_outil"("project_id", 'devis'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'devis'::"text"));



ALTER TABLE "public"."devis_public_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_public_events_read" ON "public"."devis_public_events" FOR SELECT USING (("devis_id" IN ( SELECT "d"."id"
   FROM ("public"."devis" "d"
     JOIN "public"."projects" "p" ON (("d"."project_id" = "p"."id")))
  WHERE ("p"."org_id" = "public"."get_user_org_id"()))));



CREATE POLICY "devis_public_token" ON "public"."devis" FOR SELECT USING (("public_token" IS NOT NULL));



CREATE POLICY "devis_scoped_read" ON "public"."devis" FOR SELECT USING (("public"."can_read_outil"("project_id", 'devis'::"text") OR "public"."can_read_outil"("project_id", 'budget'::"text") OR "public"."can_read_outil"("project_id", 'equipe'::"text")));



CREATE POLICY "devis_scoped_write" ON "public"."devis" USING ("public"."can_edit_outil"("project_id", 'devis'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'devis'::"text"));



ALTER TABLE "public"."devis_signatures" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "devis_signatures_read" ON "public"."devis_signatures" FOR SELECT USING (("devis_id" IN ( SELECT "d"."id"
   FROM ("public"."devis" "d"
     JOIN "public"."projects" "p" ON (("d"."project_id" = "p"."id")))
  WHERE ("p"."org_id" = "public"."get_user_org_id"()))));



CREATE POLICY "dlm_scoped_read" ON "public"."devis_ligne_membres" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."devis_lines" "dl"
     JOIN "public"."devis" "d" ON (("d"."id" = "dl"."devis_id")))
  WHERE (("dl"."id" = "devis_ligne_membres"."devis_line_id") AND "public"."can_read_outil"("d"."project_id", 'devis'::"text")))));



CREATE POLICY "dlm_scoped_write" ON "public"."devis_ligne_membres" USING ((EXISTS ( SELECT 1
   FROM ("public"."devis_lines" "dl"
     JOIN "public"."devis" "d" ON (("d"."id" = "dl"."devis_id")))
  WHERE (("dl"."id" = "devis_ligne_membres"."devis_line_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."devis_lines" "dl"
     JOIN "public"."devis" "d" ON (("d"."id" = "dl"."devis_id")))
  WHERE (("dl"."id" = "devis_ligne_membres"."devis_line_id") AND "public"."can_edit_outil"("d"."project_id", 'devis'::"text")))));



ALTER TABLE "public"."embauche_couts" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_couts_read" ON "public"."embauche_couts" FOR SELECT USING ("public"."embauche_cout_readable"("embauche_id"));



CREATE POLICY "embauche_couts_write" ON "public"."embauche_couts" USING (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM ("public"."embauches" "e"
     JOIN "public"."embauche_dossiers" "d" ON (("d"."id" = "e"."dossier_id")))
  WHERE (("e"."id" = "embauche_couts"."embauche_id") AND ("d"."org_id" = "public"."get_user_org_id"())))))) WITH CHECK (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM ("public"."embauches" "e"
     JOIN "public"."embauche_dossiers" "d" ON (("d"."id" = "e"."dossier_id")))
  WHERE (("e"."id" = "embauche_couts"."embauche_id") AND ("d"."org_id" = "public"."get_user_org_id"()))))));



ALTER TABLE "public"."embauche_dossiers" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_dossiers_delete" ON "public"."embauche_dossiers" FOR DELETE USING ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"()));



CREATE POLICY "embauche_dossiers_insert" ON "public"."embauche_dossiers" FOR INSERT WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR (("project_id" IS NOT NULL) AND "public"."can_edit_outil"("project_id", 'embauches'::"text")))));



CREATE POLICY "embauche_dossiers_read" ON "public"."embauche_dossiers" FOR SELECT USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR (("project_id" IS NOT NULL) AND "public"."can_read_outil"("project_id", 'embauches'::"text")))));



CREATE POLICY "embauche_dossiers_update" ON "public"."embauche_dossiers" FOR UPDATE USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR (("project_id" IS NOT NULL) AND "public"."can_edit_outil"("project_id", 'embauches'::"text"))))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR (("project_id" IS NOT NULL) AND "public"."can_edit_outil"("project_id", 'embauches'::"text")))));



ALTER TABLE "public"."embauche_fiche_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_fiche_tokens_prod" ON "public"."embauche_fiche_tokens" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text")))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text"))));



ALTER TABLE "public"."embauche_fiches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_fiches_prod" ON "public"."embauche_fiches" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text")))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text"))));



ALTER TABLE "public"."embauche_frais" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_frais_delete" ON "public"."embauche_frais" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_frais"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_frais_insert" ON "public"."embauche_frais" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_frais"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_frais_read" ON "public"."embauche_frais" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_frais"."embauche_id") AND "public"."embauche_dossier_readable"("e"."dossier_id")))));



CREATE POLICY "embauche_frais_update" ON "public"."embauche_frais" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_frais"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_frais"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



ALTER TABLE "public"."embauche_jours" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_jours_delete" ON "public"."embauche_jours" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_jours"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_jours_insert" ON "public"."embauche_jours" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_jours"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_jours_read" ON "public"."embauche_jours" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_jours"."embauche_id") AND "public"."embauche_dossier_readable"("e"."dossier_id")))));



CREATE POLICY "embauche_jours_update" ON "public"."embauche_jours" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_jours"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_jours"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



ALTER TABLE "public"."embauche_majorations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_majorations_delete" ON "public"."embauche_majorations" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_majorations"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_majorations_insert" ON "public"."embauche_majorations" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_majorations"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



CREATE POLICY "embauche_majorations_read" ON "public"."embauche_majorations" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_majorations"."embauche_id") AND "public"."embauche_dossier_readable"("e"."dossier_id")))));



CREATE POLICY "embauche_majorations_update" ON "public"."embauche_majorations" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_majorations"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."embauches" "e"
  WHERE (("e"."id" = "embauche_majorations"."embauche_id") AND "public"."embauche_dossier_editable"("e"."dossier_id")))));



ALTER TABLE "public"."embauche_params" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauche_params_read" ON "public"."embauche_params" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "embauche_params_write" ON "public"."embauche_params" USING ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"())) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"()));



ALTER TABLE "public"."embauches" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "embauches_delete" ON "public"."embauches" FOR DELETE USING ("public"."embauche_dossier_editable"("dossier_id"));



CREATE POLICY "embauches_insert" ON "public"."embauches" FOR INSERT WITH CHECK ("public"."embauche_dossier_editable"("dossier_id"));



CREATE POLICY "embauches_read" ON "public"."embauches" FOR SELECT USING ("public"."embauche_dossier_readable"("dossier_id"));



CREATE POLICY "embauches_update" ON "public"."embauches" FOR UPDATE USING ("public"."embauche_dossier_editable"("dossier_id")) WITH CHECK ("public"."embauche_dossier_editable"("dossier_id"));



ALTER TABLE "public"."equipe_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "equipe_share_tokens_org" ON "public"."equipe_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."event_devis_lines" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "event_devis_lines_scoped_read" ON "public"."event_devis_lines" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_devis_lines"."event_id") AND "public"."can_read_outil"("e"."project_id", 'planning'::"text")))));



CREATE POLICY "event_devis_lines_scoped_write" ON "public"."event_devis_lines" USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_devis_lines"."event_id") AND "public"."can_edit_outil"("e"."project_id", 'planning'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_devis_lines"."event_id") AND "public"."can_edit_outil"("e"."project_id", 'planning'::"text")))));



ALTER TABLE "public"."event_members" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "event_members_scoped_read" ON "public"."event_members" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_members"."event_id") AND "public"."can_read_outil"("e"."project_id", 'planning'::"text")))));



CREATE POLICY "event_members_scoped_write" ON "public"."event_members" USING ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_members"."event_id") AND "public"."can_edit_outil"("e"."project_id", 'planning'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."events" "e"
  WHERE (("e"."id" = "event_members"."event_id") AND "public"."can_edit_outil"("e"."project_id", 'planning'::"text")))));



ALTER TABLE "public"."event_types" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "event_types_org" ON "public"."event_types" USING (("org_id" = "public"."get_user_org_id"())) WITH CHECK (("org_id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "events_scoped_read" ON "public"."events" FOR SELECT USING ("public"."can_read_outil"("project_id", 'planning'::"text"));



CREATE POLICY "events_scoped_write" ON "public"."events" USING ("public"."can_edit_outil"("project_id", 'planning'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'planning'::"text"));



ALTER TABLE "public"."factures" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "factures_scoped_read" ON "public"."factures" FOR SELECT USING ("public"."can_read_outil"("project_id", 'budget'::"text"));



CREATE POLICY "factures_scoped_write" ON "public"."factures" USING ("public"."can_edit_outil"("project_id", 'budget'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'budget'::"text"));



ALTER TABLE "public"."feedback_attachments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "feedback_attachments_delete" ON "public"."feedback_attachments" FOR DELETE USING ((("uploaded_by" = "auth"."uid"()) OR ("public"."current_user_role"() = 'admin'::"text")));



CREATE POLICY "feedback_attachments_insert" ON "public"."feedback_attachments" FOR INSERT WITH CHECK ((("uploaded_by" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."feedback_tickets" "t"
  WHERE (("t"."id" = "feedback_attachments"."ticket_id") AND (("t"."user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))))))));



CREATE POLICY "feedback_attachments_read" ON "public"."feedback_attachments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."feedback_tickets" "t"
  WHERE (("t"."id" = "feedback_attachments"."ticket_id") AND (("t"."user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"])))))));



ALTER TABLE "public"."feedback_comments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "feedback_comments_delete" ON "public"."feedback_comments" FOR DELETE USING ((("user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = 'admin'::"text")));



CREATE POLICY "feedback_comments_insert" ON "public"."feedback_comments" FOR INSERT WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."feedback_tickets" "t"
  WHERE (("t"."id" = "feedback_comments"."ticket_id") AND (("t"."user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))))))));



CREATE POLICY "feedback_comments_read" ON "public"."feedback_comments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."feedback_tickets" "t"
  WHERE (("t"."id" = "feedback_comments"."ticket_id") AND (("t"."user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"])))))));



CREATE POLICY "feedback_comments_update" ON "public"."feedback_comments" FOR UPDATE USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."feedback_tickets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "feedback_tickets_delete" ON "public"."feedback_tickets" FOR DELETE USING (("public"."current_user_role"() = 'admin'::"text"));



CREATE POLICY "feedback_tickets_insert" ON "public"."feedback_tickets" FOR INSERT WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "feedback_tickets_read" ON "public"."feedback_tickets" FOR SELECT USING ((("user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))));



CREATE POLICY "feedback_tickets_update" ON "public"."feedback_tickets" FOR UPDATE USING ((("user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"])))) WITH CHECK ((("user_id" = "auth"."uid"()) OR ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))));



ALTER TABLE "public"."fournisseurs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "fournisseurs_scoped_read" ON "public"."fournisseurs" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "fournisseurs_scoped_write" ON "public"."fournisseurs" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"])))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"]))));



ALTER TABLE "public"."grille_cc" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "grille_cc_read" ON "public"."grille_cc" FOR SELECT USING (true);



ALTER TABLE "public"."ical_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "ical_tokens_read" ON "public"."ical_tokens" FOR SELECT USING ((("org_id" = "public"."get_user_org_id"()) AND (("user_id" IS NULL) OR ("user_id" = "auth"."uid"()))));



CREATE POLICY "ical_tokens_write" ON "public"."ical_tokens" USING ((("org_id" = "public"."get_user_org_id"()) AND (("user_id" IS NULL) OR ("user_id" = "auth"."uid"())))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND (("user_id" IS NULL) OR ("user_id" = "auth"."uid"()))));



ALTER TABLE "public"."invitations_log" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "invitations_log_read" ON "public"."invitations_log" FOR SELECT USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))));



CREATE POLICY "invitations_log_update" ON "public"."invitations_log" FOR UPDATE USING ((("org_id" = "public"."get_user_org_id"()) AND (("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"])) OR ("lower"("email") = "lower"(COALESCE(("auth"."jwt"() ->> 'email'::"text"), ''::"text"))))));



CREATE POLICY "invitations_log_write" ON "public"."invitations_log" FOR INSERT WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text"]))));



ALTER TABLE "public"."jours_tournage" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "jours_tournage_scoped_read" ON "public"."jours_tournage" FOR SELECT USING ("public"."can_read_outil"("project_id", 'planning'::"text"));



CREATE POLICY "jours_tournage_scoped_write" ON "public"."jours_tournage" USING ("public"."can_edit_outil"("project_id", 'planning'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'planning'::"text"));



CREATE POLICY "lieu_maps_scoped_read" ON "public"."projet_lieu_maps" FOR SELECT USING ("public"."can_read_outil"("project_id", 'plans'::"text"));



CREATE POLICY "lieu_maps_scoped_write" ON "public"."projet_lieu_maps" USING ("public"."can_edit_outil"("project_id", 'plans'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'plans'::"text"));



CREATE POLICY "lieu_overlays_scoped_read" ON "public"."projet_lieu_overlays" FOR SELECT USING ("public"."can_read_outil"("project_id", 'plans'::"text"));



CREATE POLICY "lieu_overlays_scoped_write" ON "public"."projet_lieu_overlays" USING ("public"."can_edit_outil"("project_id", 'plans'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'plans'::"text"));



CREATE POLICY "lieu_pois_scoped_read" ON "public"."projet_lieu_pois" FOR SELECT USING ("public"."can_read_outil"("project_id", 'plans'::"text"));



CREATE POLICY "lieu_pois_scoped_write" ON "public"."projet_lieu_pois" USING ("public"."can_edit_outil"("project_id", 'plans'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'plans'::"text"));



ALTER TABLE "public"."livrable_blocks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "livrable_blocks_scoped_read" ON "public"."livrable_blocks" FOR SELECT USING ("public"."can_read_outil"("project_id", 'livrables'::"text"));



CREATE POLICY "livrable_blocks_scoped_write" ON "public"."livrable_blocks" USING ("public"."can_edit_outil"("project_id", 'livrables'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'livrables'::"text"));



ALTER TABLE "public"."livrable_etapes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "livrable_etapes_scoped_read" ON "public"."livrable_etapes" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_etapes"."livrable_id") AND "public"."can_read_outil"("l"."project_id", 'livrables'::"text")))));



CREATE POLICY "livrable_etapes_scoped_write" ON "public"."livrable_etapes" USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_etapes"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'livrables'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_etapes"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'livrables'::"text")))));



ALTER TABLE "public"."livrable_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "livrable_share_tokens_scoped_read" ON "public"."livrable_share_tokens" FOR SELECT USING ("public"."can_read_outil"("project_id", 'livrables'::"text"));



CREATE POLICY "livrable_share_tokens_scoped_write" ON "public"."livrable_share_tokens" USING ("public"."can_edit_outil"("project_id", 'livrables'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'livrables'::"text"));



ALTER TABLE "public"."livrable_versions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "livrable_versions_scoped_read" ON "public"."livrable_versions" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_versions"."livrable_id") AND "public"."can_read_outil"("l"."project_id", 'livrables'::"text")))));



CREATE POLICY "livrable_versions_scoped_write" ON "public"."livrable_versions" USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_versions"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'livrables'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "livrable_versions"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'livrables'::"text")))));



ALTER TABLE "public"."livrables" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "livrables_scoped_read" ON "public"."livrables" FOR SELECT USING ("public"."can_read_outil"("project_id", 'livrables'::"text"));



CREATE POLICY "livrables_scoped_write" ON "public"."livrables" USING ("public"."can_edit_outil"("project_id", 'livrables'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'livrables'::"text"));



ALTER TABLE "public"."locations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "locations_org" ON "public"."locations" USING (("org_id" = "public"."get_user_org_id"())) WITH CHECK (("org_id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."logistique_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "logistique_share_tokens_org" ON "public"."logistique_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."materiel_bdd" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "materiel_bdd_org_read" ON "public"."materiel_bdd" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "materiel_bdd_org_write" ON "public"."materiel_bdd" USING ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"())) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"()));



CREATE POLICY "matos_attach_scoped_read" ON "public"."matos_version_attachments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_attachments"."version_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_attach_scoped_write" ON "public"."matos_version_attachments" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_attachments"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_attachments"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_blocks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_blocks_scoped_read" ON "public"."matos_blocks" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_blocks"."version_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_blocks_scoped_write" ON "public"."matos_blocks" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_blocks"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_blocks"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_check_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_check_tokens_scoped_read" ON "public"."matos_check_tokens" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_check_tokens"."version_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_check_tokens_scoped_write" ON "public"."matos_check_tokens" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_check_tokens"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_check_tokens"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_item_comments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_item_comments_scoped_read" ON "public"."matos_item_comments" FOR SELECT USING (((("item_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_comments"."item_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text"))))) OR (("block_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_item_comments"."block_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))))));



CREATE POLICY "matos_item_comments_scoped_write" ON "public"."matos_item_comments" USING (((("item_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_comments"."item_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) OR (("block_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_item_comments"."block_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))))) WITH CHECK (((("item_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_comments"."item_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) OR (("block_id" IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_item_comments"."block_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))))));



ALTER TABLE "public"."matos_item_loueurs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_item_loueurs_scoped_read" ON "public"."matos_item_loueurs" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_loueurs"."item_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_item_loueurs_scoped_write" ON "public"."matos_item_loueurs" USING ((EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_loueurs"."item_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM (("public"."matos_items" "mi"
     JOIN "public"."matos_blocks" "mb" ON (("mb"."id" = "mi"."block_id")))
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mi"."id" = "matos_item_loueurs"."item_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_item_photos" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_item_photos_read_authed" ON "public"."matos_item_photos" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_item_photos"."version_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_item_photos_write_authed" ON "public"."matos_item_photos" TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_item_photos"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_item_photos"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_items_scoped_read" ON "public"."matos_items" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_items"."block_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_items_scoped_write" ON "public"."matos_items" USING ((EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_items"."block_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."matos_blocks" "mb"
     JOIN "public"."matos_versions" "mv" ON (("mv"."id" = "mb"."version_id")))
  WHERE (("mb"."id" = "matos_items"."block_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."matos_list_templates" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_list_templates_org_read" ON "public"."matos_list_templates" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "matos_list_templates_org_write" ON "public"."matos_list_templates" USING (("org_id" = "public"."get_user_org_id"())) WITH CHECK (("org_id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."matos_listes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_listes_scoped_read" ON "public"."matos_listes" FOR SELECT USING ("public"."can_read_outil"("project_id", 'materiel'::"text"));



CREATE POLICY "matos_listes_scoped_write" ON "public"."matos_listes" USING ("public"."can_edit_outil"("project_id", 'materiel'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'materiel'::"text"));



ALTER TABLE "public"."matos_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_share_tokens_org" ON "public"."matos_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."matos_version_attachments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."matos_version_loueur_infos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."matos_versions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "matos_versions_scoped_read" ON "public"."matos_versions" FOR SELECT USING ("public"."can_read_outil"("project_id", 'materiel'::"text"));



CREATE POLICY "matos_versions_scoped_write" ON "public"."matos_versions" USING ("public"."can_edit_outil"("project_id", 'materiel'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'materiel'::"text"));



CREATE POLICY "matos_vli_scoped_read" ON "public"."matos_version_loueur_infos" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_loueur_infos"."version_id") AND "public"."can_read_outil"("mv"."project_id", 'materiel'::"text")))));



CREATE POLICY "matos_vli_scoped_write" ON "public"."matos_version_loueur_infos" USING ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_loueur_infos"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."matos_versions" "mv"
  WHERE (("mv"."id" = "matos_version_loueur_infos"."version_id") AND "public"."can_edit_outil"("mv"."project_id", 'materiel'::"text")))));



ALTER TABLE "public"."metier_template_permissions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "metier_template_permissions_read" ON "public"."metier_template_permissions" FOR SELECT USING (("template_id" IN ( SELECT "metiers_template"."id"
   FROM "public"."metiers_template"
  WHERE (("metiers_template"."org_id" IS NULL) OR ("metiers_template"."org_id" = "public"."get_user_org_id"())))));



CREATE POLICY "metier_template_permissions_write" ON "public"."metier_template_permissions" USING ((("template_id" IN ( SELECT "metiers_template"."id"
   FROM "public"."metiers_template"
  WHERE (("metiers_template"."is_system" = false) AND ("metiers_template"."org_id" = "public"."get_user_org_id"())))) AND (EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = 'admin'::"text"))))));



ALTER TABLE "public"."metiers_template" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "metiers_template_read" ON "public"."metiers_template" FOR SELECT USING ((("org_id" IS NULL) OR ("org_id" = "public"."get_user_org_id"())));



CREATE POLICY "metiers_template_write" ON "public"."metiers_template" USING ((("is_system" = false) AND ("org_id" = "public"."get_user_org_id"()) AND (EXISTS ( SELECT 1
   FROM "public"."profiles"
  WHERE (("profiles"."id" = "auth"."uid"()) AND ("profiles"."role" = 'admin'::"text"))))));



ALTER TABLE "public"."minimas_convention" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."minimas_etsce" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "minimas_etsce_read" ON "public"."minimas_etsce" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "moodboard_cards_delete" ON "public"."projet_moodboard_cards" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_moodboard_sections" "s"
  WHERE (("s"."id" = "projet_moodboard_cards"."section_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_cards_insert" ON "public"."projet_moodboard_cards" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_moodboard_sections" "s"
  WHERE (("s"."id" = "projet_moodboard_cards"."section_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_cards_read" ON "public"."projet_moodboard_cards" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_moodboard_sections" "s"
  WHERE (("s"."id" = "projet_moodboard_cards"."section_id") AND "public"."can_read_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_cards_update" ON "public"."projet_moodboard_cards" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_moodboard_sections" "s"
  WHERE (("s"."id" = "projet_moodboard_cards"."section_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_moodboard_sections" "s"
  WHERE (("s"."id" = "projet_moodboard_cards"."section_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_comments_delete" ON "public"."projet_moodboard_comments" FOR DELETE USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_comments"."card_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text"))))));



CREATE POLICY "moodboard_comments_insert" ON "public"."projet_moodboard_comments" FOR INSERT WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_comments"."card_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text"))))));



CREATE POLICY "moodboard_comments_read" ON "public"."projet_moodboard_comments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_comments"."card_id") AND "public"."can_read_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_comments_update" ON "public"."projet_moodboard_comments" FOR UPDATE USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "moodboard_reactions_delete" ON "public"."projet_moodboard_reactions" FOR DELETE USING (("user_id" = "auth"."uid"()));



CREATE POLICY "moodboard_reactions_insert" ON "public"."projet_moodboard_reactions" FOR INSERT WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_reactions"."card_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text"))))));



CREATE POLICY "moodboard_reactions_read" ON "public"."projet_moodboard_reactions" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_reactions"."card_id") AND "public"."can_read_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_sections_delete" ON "public"."projet_moodboard_sections" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'moodboard'::"text"));



CREATE POLICY "moodboard_sections_insert" ON "public"."projet_moodboard_sections" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'moodboard'::"text"));



CREATE POLICY "moodboard_sections_read" ON "public"."projet_moodboard_sections" FOR SELECT USING ("public"."can_read_outil"("project_id", 'moodboard'::"text"));



CREATE POLICY "moodboard_sections_update" ON "public"."projet_moodboard_sections" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'moodboard'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'moodboard'::"text"));



CREATE POLICY "moodboard_tags_delete" ON "public"."projet_moodboard_tags" FOR DELETE USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_tags"."card_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text"))))));



CREATE POLICY "moodboard_tags_insert" ON "public"."projet_moodboard_tags" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_tags"."card_id") AND "public"."can_edit_outil"("s"."project_id", 'moodboard'::"text")))));



CREATE POLICY "moodboard_tags_read" ON "public"."projet_moodboard_tags" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_moodboard_cards" "c"
     JOIN "public"."projet_moodboard_sections" "s" ON (("s"."id" = "c"."section_id")))
  WHERE (("c"."id" = "projet_moodboard_tags"."card_id") AND "public"."can_read_outil"("s"."project_id", 'moodboard'::"text")))));



ALTER TABLE "public"."musique_autor_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "musique_autor_share_tokens_org" ON "public"."musique_autor_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



CREATE POLICY "musique_comments_delete" ON "public"."projet_musique_comments" FOR DELETE USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_comments"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_comments_insert" ON "public"."projet_musique_comments" FOR INSERT WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_comments"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_comments_read" ON "public"."projet_musique_comments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_comments"."proposition_id") AND "public"."can_read_outil"("p"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_comments_update" ON "public"."projet_musique_comments" FOR UPDATE USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



CREATE POLICY "musique_livrable_link_delete" ON "public"."projet_musique_livrable_link" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "projet_musique_livrable_link"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_livrable_link_insert" ON "public"."projet_musique_livrable_link" FOR INSERT WITH CHECK (((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "projet_musique_livrable_link"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'musiques'::"text")))) AND (EXISTS ( SELECT 1
   FROM ("public"."projet_musique_propositions" "p"
     JOIN "public"."livrables" "l" ON (("l"."id" = "projet_musique_livrable_link"."livrable_id")))
  WHERE (("p"."id" = "projet_musique_livrable_link"."proposition_id") AND ("p"."project_id" = "l"."project_id"))))));



CREATE POLICY "musique_livrable_link_read" ON "public"."projet_musique_livrable_link" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "projet_musique_livrable_link"."livrable_id") AND "public"."can_read_outil"("l"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_livrable_link_update" ON "public"."projet_musique_livrable_link" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "projet_musique_livrable_link"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'musiques'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."livrables" "l"
  WHERE (("l"."id" = "projet_musique_livrable_link"."livrable_id") AND "public"."can_edit_outil"("l"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_notes_delete" ON "public"."projet_musique_notes" FOR DELETE USING ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_notes"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_notes_insert" ON "public"."projet_musique_notes" FOR INSERT WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_notes"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_notes_read" ON "public"."projet_musique_notes" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_notes"."proposition_id") AND "public"."can_read_outil"("p"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_notes_update" ON "public"."projet_musique_notes" FOR UPDATE USING ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_notes"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text")))))) WITH CHECK ((("user_id" = "auth"."uid"()) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_notes"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_propositions_delete" ON "public"."projet_musique_propositions" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "musique_propositions_insert" ON "public"."projet_musique_propositions" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "musique_propositions_read" ON "public"."projet_musique_propositions" FOR SELECT USING ("public"."can_read_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "musique_propositions_update" ON "public"."projet_musique_propositions" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "musique_tags_delete" ON "public"."projet_musique_tags" FOR DELETE USING (((("user_id" = "auth"."uid"()) OR "public"."can_edit_outil"(( SELECT "p"."project_id"
   FROM "public"."projet_musique_propositions" "p"
  WHERE ("p"."id" = "projet_musique_tags"."proposition_id")), 'musiques'::"text")) AND (EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_tags"."proposition_id") AND "public"."can_read_outil"("p"."project_id", 'musiques'::"text"))))));



CREATE POLICY "musique_tags_insert" ON "public"."projet_musique_tags" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_tags"."proposition_id") AND "public"."can_edit_outil"("p"."project_id", 'musiques'::"text")))));



CREATE POLICY "musique_tags_read" ON "public"."projet_musique_tags" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_musique_propositions" "p"
  WHERE (("p"."id" = "projet_musique_tags"."proposition_id") AND "public"."can_read_outil"("p"."project_id", 'musiques'::"text")))));



ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "notifications_delete_own" ON "public"."notifications" FOR DELETE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "notifications_select_own" ON "public"."notifications" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "notifications_update_own" ON "public"."notifications" FOR UPDATE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "org_delete" ON "public"."organisations" FOR DELETE USING (("id" = "public"."get_user_org_id"()));



CREATE POLICY "org_insert" ON "public"."organisations" FOR INSERT WITH CHECK (("auth"."uid"() IS NOT NULL));



CREATE POLICY "org_select" ON "public"."organisations" FOR SELECT USING (("id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."org_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "org_settings_select" ON "public"."org_settings" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "org_settings_update" ON "public"."org_settings" FOR UPDATE USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = 'admin'::"text"))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = 'admin'::"text")));



CREATE POLICY "org_settings_upsert" ON "public"."org_settings" FOR INSERT WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = 'admin'::"text")));



CREATE POLICY "org_update" ON "public"."organisations" FOR UPDATE USING (("id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."organisations" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."outils_catalogue" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "outils_catalogue_read" ON "public"."outils_catalogue" FOR SELECT USING (("auth"."uid"() IS NOT NULL));



CREATE POLICY "pap_admin_write" ON "public"."project_access_permissions" USING (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access_permissions"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"())))))) WITH CHECK (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access_permissions"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"()))))));



CREATE POLICY "pap_read_self_or_admin" ON "public"."project_access_permissions" FOR SELECT USING ((("user_id" = "auth"."uid"()) OR ("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access_permissions"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"()))))) OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id"))));



ALTER TABLE "public"."plan_categories" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plan_categories_admin_write" ON "public"."plan_categories" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = 'admin'::"text"))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = 'admin'::"text")));



CREATE POLICY "plan_categories_org_read" ON "public"."plan_categories" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



ALTER TABLE "public"."plan_versions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plan_versions_scoped_read" ON "public"."plan_versions" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."plans" "p"
  WHERE (("p"."id" = "plan_versions"."plan_id") AND "public"."can_read_outil"("p"."project_id", 'plans'::"text")))));



CREATE POLICY "plan_versions_scoped_write" ON "public"."plan_versions" USING ((EXISTS ( SELECT 1
   FROM "public"."plans" "p"
  WHERE (("p"."id" = "plan_versions"."plan_id") AND "public"."can_edit_outil"("p"."project_id", 'plans'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."plans" "p"
  WHERE (("p"."id" = "plan_versions"."plan_id") AND "public"."can_edit_outil"("p"."project_id", 'plans'::"text")))));



ALTER TABLE "public"."planning_items" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "planning_items_scoped_read" ON "public"."planning_items" FOR SELECT USING ("public"."can_read_outil"("project_id", 'planning'::"text"));



CREATE POLICY "planning_items_scoped_write" ON "public"."planning_items" USING ("public"."can_edit_outil"("project_id", 'planning'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'planning'::"text"));



ALTER TABLE "public"."planning_phases" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "planning_phases_scoped_read" ON "public"."planning_phases" FOR SELECT USING ("public"."can_read_outil"("project_id", 'planning'::"text"));



CREATE POLICY "planning_phases_scoped_write" ON "public"."planning_phases" USING ("public"."can_edit_outil"("project_id", 'planning'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'planning'::"text"));



ALTER TABLE "public"."planning_views" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "planning_views_read" ON "public"."planning_views" FOR SELECT USING ((("org_id" = "public"."get_user_org_id"()) AND (("is_shared" = true) OR ("created_by" = "auth"."uid"()))));



CREATE POLICY "planning_views_write" ON "public"."planning_views" USING ((("org_id" = "public"."get_user_org_id"()) AND (("is_shared" = true) OR ("created_by" = "auth"."uid"())))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND (("is_shared" = true) OR ("created_by" = "auth"."uid"()))));



ALTER TABLE "public"."plans" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."plans_canvas" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."plans_canvas_comments" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plans_canvas_comments_read" ON "public"."plans_canvas_comments" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_comments"."canvas_id") AND "public"."can_read_outil"("c"."project_id", 'plans'::"text")))));



CREATE POLICY "plans_canvas_comments_write" ON "public"."plans_canvas_comments" USING ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_comments"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_comments"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text")))));



CREATE POLICY "plans_canvas_scoped_read" ON "public"."plans_canvas" FOR SELECT USING ("public"."can_read_outil"("project_id", 'plans'::"text"));



CREATE POLICY "plans_canvas_scoped_write" ON "public"."plans_canvas" USING ("public"."can_edit_outil"("project_id", 'plans'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'plans'::"text"));



ALTER TABLE "public"."plans_canvas_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plans_canvas_tokens_scoped" ON "public"."plans_canvas_share_tokens" USING ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_share_tokens"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_share_tokens"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text")))));



ALTER TABLE "public"."plans_canvas_versions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plans_canvas_versions_scoped_read" ON "public"."plans_canvas_versions" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_versions"."canvas_id") AND "public"."can_read_outil"("c"."project_id", 'plans'::"text")))));



CREATE POLICY "plans_canvas_versions_scoped_write" ON "public"."plans_canvas_versions" USING ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_versions"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."plans_canvas" "c"
  WHERE (("c"."id" = "plans_canvas_versions"."canvas_id") AND "public"."can_edit_outil"("c"."project_id", 'plans'::"text")))));



CREATE POLICY "plans_scoped_read" ON "public"."plans" FOR SELECT USING ("public"."can_read_outil"("project_id", 'plans'::"text"));



CREATE POLICY "plans_scoped_write" ON "public"."plans" USING ("public"."can_edit_outil"("project_id", 'plans'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'plans'::"text"));



ALTER TABLE "public"."plans_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "plans_share_tokens_org" ON "public"."plans_share_tokens" USING (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"())))) WITH CHECK (("project_id" IN ( SELECT "projects"."id"
   FROM "public"."projects"
  WHERE ("projects"."org_id" = "public"."get_user_org_id"()))));



ALTER TABLE "public"."produits_bdd" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "produits_scoped_read" ON "public"."produits_bdd" FOR SELECT USING (("org_id" = "public"."get_user_org_id"()));



CREATE POLICY "produits_scoped_write" ON "public"."produits_bdd" USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"])))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."current_user_role"() = ANY (ARRAY['admin'::"text", 'charge_prod'::"text", 'coordinateur'::"text"]))));



ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_read_same_org" ON "public"."profiles" FOR SELECT USING ((("id" = "auth"."uid"()) OR (("org_id" IS NOT NULL) AND ("org_id" = "public"."get_user_org_id"()))));



CREATE POLICY "profiles_update_own" ON "public"."profiles" FOR UPDATE USING (("id" = "auth"."uid"())) WITH CHECK (("id" = "auth"."uid"()));



ALTER TABLE "public"."project_access" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_access_admin_write" ON "public"."project_access" USING (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"())))))) WITH CHECK (("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"()))))));



ALTER TABLE "public"."project_access_permissions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_access_read_self_or_admin" ON "public"."project_access" FOR SELECT USING ((("user_id" = "auth"."uid"()) OR ("public"."is_admin"() AND (EXISTS ( SELECT 1
   FROM "public"."projects" "p"
  WHERE (("p"."id" = "project_access"."project_id") AND ("p"."org_id" = "public"."get_user_org_id"()))))) OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id"))));



ALTER TABLE "public"."project_share_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_share_tokens_scoped_read" ON "public"."project_share_tokens" FOR SELECT USING (("public"."is_admin"() OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id"))));



CREATE POLICY "project_share_tokens_scoped_write" ON "public"."project_share_tokens" USING (("public"."is_admin"() OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id")))) WITH CHECK (("public"."is_admin"() OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id"))));



ALTER TABLE "public"."projects" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projects_scoped_delete" ON "public"."projects" FOR DELETE USING ((("org_id" = "public"."get_user_org_id"()) AND "public"."is_admin"()));



CREATE POLICY "projects_scoped_insert" ON "public"."projects" FOR INSERT WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text"))));



CREATE POLICY "projects_scoped_read" ON "public"."projects" FOR SELECT USING ((("org_id" = "public"."get_user_org_id"()) AND "public"."can_see_project"("id")));



CREATE POLICY "projects_scoped_update" ON "public"."projects" FOR UPDATE USING ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR (("public"."current_user_role"() = 'charge_prod'::"text") AND "public"."is_project_member"("id")) OR "public"."can_edit_outil"("id", 'projet_info'::"text")))) WITH CHECK ((("org_id" = "public"."get_user_org_id"()) AND ("public"."is_admin"() OR ("public"."current_user_role"() = 'charge_prod'::"text") OR "public"."can_edit_outil"("id", 'projet_info'::"text"))));



ALTER TABLE "public"."projet_artistes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_artistes_delete" ON "public"."projet_artistes" FOR DELETE USING (("public"."can_edit_outil"("project_id", 'deroule'::"text") OR "public"."can_edit_outil"("project_id", 'musiques'::"text")));



CREATE POLICY "projet_artistes_insert" ON "public"."projet_artistes" FOR INSERT WITH CHECK (("public"."can_edit_outil"("project_id", 'deroule'::"text") OR "public"."can_edit_outil"("project_id", 'musiques'::"text")));



CREATE POLICY "projet_artistes_read" ON "public"."projet_artistes" FOR SELECT USING ("public"."can_see_project"("project_id"));



CREATE POLICY "projet_artistes_update" ON "public"."projet_artistes" FOR UPDATE USING (("public"."can_edit_outil"("project_id", 'deroule'::"text") OR "public"."can_edit_outil"("project_id", 'musiques'::"text"))) WITH CHECK (("public"."can_edit_outil"("project_id", 'deroule'::"text") OR "public"."can_edit_outil"("project_id", 'musiques'::"text")));



ALTER TABLE "public"."projet_contenu_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_contenu_events_delete" ON "public"."projet_contenu_events" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_events_insert" ON "public"."projet_contenu_events" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_events_read" ON "public"."projet_contenu_events" FOR SELECT USING ("public"."can_read_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_events_update" ON "public"."projet_contenu_events" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



ALTER TABLE "public"."projet_contenu_refs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_contenu_refs_delete" ON "public"."projet_contenu_refs" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_refs_insert" ON "public"."projet_contenu_refs" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_refs_read" ON "public"."projet_contenu_refs" FOR SELECT USING ("public"."can_read_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenu_refs_update" ON "public"."projet_contenu_refs" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



ALTER TABLE "public"."projet_contenus" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_contenus_delete" ON "public"."projet_contenus" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenus_insert" ON "public"."projet_contenus" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenus_read" ON "public"."projet_contenus" FOR SELECT USING ("public"."can_read_outil"("project_id", 'contenus'::"text"));



CREATE POLICY "projet_contenus_update" ON "public"."projet_contenus" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'contenus'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'contenus'::"text"));



ALTER TABLE "public"."projet_deroule_creneau_membres" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_deroule_creneau_membres_delete" ON "public"."projet_deroule_creneau_membres" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_deroule_creneaux" "c"
     JOIN "public"."projet_deroules" "d" ON (("d"."id" = "c"."deroule_id")))
  WHERE (("c"."id" = "projet_deroule_creneau_membres"."creneau_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneau_membres_insert" ON "public"."projet_deroule_creneau_membres" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."projet_deroule_creneaux" "c"
     JOIN "public"."projet_deroules" "d" ON (("d"."id" = "c"."deroule_id")))
  WHERE (("c"."id" = "projet_deroule_creneau_membres"."creneau_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneau_membres_read" ON "public"."projet_deroule_creneau_membres" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_deroule_creneaux" "c"
     JOIN "public"."projet_deroules" "d" ON (("d"."id" = "c"."deroule_id")))
  WHERE (("c"."id" = "projet_deroule_creneau_membres"."creneau_id") AND "public"."can_read_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneau_membres_update" ON "public"."projet_deroule_creneau_membres" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM ("public"."projet_deroule_creneaux" "c"
     JOIN "public"."projet_deroules" "d" ON (("d"."id" = "c"."deroule_id")))
  WHERE (("c"."id" = "projet_deroule_creneau_membres"."creneau_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM ("public"."projet_deroule_creneaux" "c"
     JOIN "public"."projet_deroules" "d" ON (("d"."id" = "c"."deroule_id")))
  WHERE (("c"."id" = "projet_deroule_creneau_membres"."creneau_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



ALTER TABLE "public"."projet_deroule_creneaux" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_deroule_creneaux_delete" ON "public"."projet_deroule_creneaux" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_creneaux"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneaux_insert" ON "public"."projet_deroule_creneaux" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_creneaux"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneaux_read" ON "public"."projet_deroule_creneaux" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_creneaux"."deroule_id") AND "public"."can_read_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_creneaux_update" ON "public"."projet_deroule_creneaux" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_creneaux"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_creneaux"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



ALTER TABLE "public"."projet_deroule_lanes" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_deroule_lanes_delete" ON "public"."projet_deroule_lanes" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_lanes"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_lanes_insert" ON "public"."projet_deroule_lanes" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_lanes"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_lanes_read" ON "public"."projet_deroule_lanes" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_lanes"."deroule_id") AND "public"."can_read_outil"("d"."project_id", 'deroule'::"text")))));



CREATE POLICY "projet_deroule_lanes_update" ON "public"."projet_deroule_lanes" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_lanes"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_deroules" "d"
  WHERE (("d"."id" = "projet_deroule_lanes"."deroule_id") AND "public"."can_edit_outil"("d"."project_id", 'deroule'::"text")))));



ALTER TABLE "public"."projet_deroules" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_deroules_delete" ON "public"."projet_deroules" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'deroule'::"text"));



CREATE POLICY "projet_deroules_insert" ON "public"."projet_deroules" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'deroule'::"text"));



CREATE POLICY "projet_deroules_read" ON "public"."projet_deroules" FOR SELECT USING ("public"."can_read_outil"("project_id", 'deroule'::"text"));



CREATE POLICY "projet_deroules_update" ON "public"."projet_deroules" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'deroule'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'deroule'::"text"));



ALTER TABLE "public"."projet_lieu_maps" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_lieu_overlays" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_lieu_pois" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_livrable_config" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_livrable_config_scoped_read" ON "public"."projet_livrable_config" FOR SELECT USING ("public"."can_read_outil"("project_id", 'livrables'::"text"));



CREATE POLICY "projet_livrable_config_scoped_write" ON "public"."projet_livrable_config" USING ("public"."can_edit_outil"("project_id", 'livrables'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'livrables'::"text"));



ALTER TABLE "public"."projet_logistique_docs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_docs_delete" ON "public"."projet_logistique_docs" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_docs_insert" ON "public"."projet_logistique_docs" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_docs_read" ON "public"."projet_logistique_docs" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_docs_update" ON "public"."projet_logistique_docs" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_hebergement_membres" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_hebergement_membres_delete" ON "public"."projet_logistique_hebergement_membres" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergement_membres_insert" ON "public"."projet_logistique_hebergement_membres" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergement_membres_read" ON "public"."projet_logistique_hebergement_membres" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergement_membres_update" ON "public"."projet_logistique_hebergement_membres" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_hebergements" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_hebergements_delete" ON "public"."projet_logistique_hebergements" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergements_insert" ON "public"."projet_logistique_hebergements" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergements_read" ON "public"."projet_logistique_hebergements" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_hebergements_update" ON "public"."projet_logistique_hebergements" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_nuits" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_nuits_delete" ON "public"."projet_logistique_nuits" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_nuits_insert" ON "public"."projet_logistique_nuits" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_nuits_read" ON "public"."projet_logistique_nuits" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_nuits_update" ON "public"."projet_logistique_nuits" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_repas" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_repas_delete" ON "public"."projet_logistique_repas" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_repas_insert" ON "public"."projet_logistique_repas" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_repas_read" ON "public"."projet_logistique_repas" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_repas_update" ON "public"."projet_logistique_repas" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_trajets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_trajets_delete" ON "public"."projet_logistique_trajets" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_trajets_insert" ON "public"."projet_logistique_trajets" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_trajets_read" ON "public"."projet_logistique_trajets" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_trajets_update" ON "public"."projet_logistique_trajets" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_v0_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_v0_documents_delete" ON "public"."projet_logistique_v0_documents" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_entries" "e"
  WHERE (("e"."id" = "projet_logistique_v0_documents"."entry_id") AND "public"."can_edit_outil"("e"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_documents_insert" ON "public"."projet_logistique_v0_documents" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_entries" "e"
  WHERE (("e"."id" = "projet_logistique_v0_documents"."entry_id") AND "public"."can_edit_outil"("e"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_documents_read" ON "public"."projet_logistique_v0_documents" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_entries" "e"
  WHERE (("e"."id" = "projet_logistique_v0_documents"."entry_id") AND "public"."can_read_outil"("e"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_documents_update" ON "public"."projet_logistique_v0_documents" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_entries" "e"
  WHERE (("e"."id" = "projet_logistique_v0_documents"."entry_id") AND "public"."can_edit_outil"("e"."project_id", 'logistique_v0'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_entries" "e"
  WHERE (("e"."id" = "projet_logistique_v0_documents"."entry_id") AND "public"."can_edit_outil"("e"."project_id", 'logistique_v0'::"text")))));



ALTER TABLE "public"."projet_logistique_v0_entries" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_v0_entries_delete" ON "public"."projet_logistique_v0_entries" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_entries_insert" ON "public"."projet_logistique_v0_entries" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_entries_read" ON "public"."projet_logistique_v0_entries" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_entries_update" ON "public"."projet_logistique_v0_entries" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_logistique_v0_global" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_v0_global_delete" ON "public"."projet_logistique_v0_global" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_global_docs_delete" ON "public"."projet_logistique_v0_global_documents" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_global" "g"
  WHERE (("g"."id" = "projet_logistique_v0_global_documents"."global_id") AND "public"."can_edit_outil"("g"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_global_docs_insert" ON "public"."projet_logistique_v0_global_documents" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_global" "g"
  WHERE (("g"."id" = "projet_logistique_v0_global_documents"."global_id") AND "public"."can_edit_outil"("g"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_global_docs_read" ON "public"."projet_logistique_v0_global_documents" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_global" "g"
  WHERE (("g"."id" = "projet_logistique_v0_global_documents"."global_id") AND "public"."can_read_outil"("g"."project_id", 'logistique_v0'::"text")))));



CREATE POLICY "projet_logistique_v0_global_docs_update" ON "public"."projet_logistique_v0_global_documents" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_global" "g"
  WHERE (("g"."id" = "projet_logistique_v0_global_documents"."global_id") AND "public"."can_edit_outil"("g"."project_id", 'logistique_v0'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_logistique_v0_global" "g"
  WHERE (("g"."id" = "projet_logistique_v0_global_documents"."global_id") AND "public"."can_edit_outil"("g"."project_id", 'logistique_v0'::"text")))));



ALTER TABLE "public"."projet_logistique_v0_global_documents" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_logistique_v0_global_insert" ON "public"."projet_logistique_v0_global" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_global_read" ON "public"."projet_logistique_v0_global" FOR SELECT USING ("public"."can_read_outil"("project_id", 'logistique_v0'::"text"));



CREATE POLICY "projet_logistique_v0_global_update" ON "public"."projet_logistique_v0_global" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'logistique_v0'::"text"));



ALTER TABLE "public"."projet_membres" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_membres_scoped_delete" ON "public"."projet_membres" FOR DELETE USING (("public"."is_admin"() OR (("public"."current_user_role"() = ANY (ARRAY['charge_prod'::"text", 'coordinateur'::"text"])) AND "public"."is_project_member"("project_id"))));



CREATE POLICY "projet_membres_scoped_insert" ON "public"."projet_membres" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_membres_scoped_read" ON "public"."projet_membres" FOR SELECT USING ("public"."can_read_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_membres_scoped_update" ON "public"."projet_membres" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'equipe'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_membres_scoped_write" ON "public"."projet_membres" USING ("public"."can_edit_outil"("project_id", 'equipe'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



ALTER TABLE "public"."projet_moodboard_cards" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_moodboard_comments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_moodboard_reactions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_moodboard_sections" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_moodboard_tags" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_musique_autorisation_events" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_musique_autorisation_events_delete" ON "public"."projet_musique_autorisation_events" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisation_events_insert" ON "public"."projet_musique_autorisation_events" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisation_events_read" ON "public"."projet_musique_autorisation_events" FOR SELECT USING ("public"."can_read_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisation_events_update" ON "public"."projet_musique_autorisation_events" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



ALTER TABLE "public"."projet_musique_autorisations" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_musique_autorisations_delete" ON "public"."projet_musique_autorisations" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisations_insert" ON "public"."projet_musique_autorisations" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisations_read" ON "public"."projet_musique_autorisations" FOR SELECT USING ("public"."can_read_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_autorisations_update" ON "public"."projet_musique_autorisations" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



ALTER TABLE "public"."projet_musique_berceau_blocs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_musique_berceau_blocs_delete" ON "public"."projet_musique_berceau_blocs" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceau_blocs_insert" ON "public"."projet_musique_berceau_blocs" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceau_blocs_read" ON "public"."projet_musique_berceau_blocs" FOR SELECT USING ("public"."can_read_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceau_blocs_update" ON "public"."projet_musique_berceau_blocs" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



ALTER TABLE "public"."projet_musique_berceaux" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_musique_berceaux_delete" ON "public"."projet_musique_berceaux" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceaux_insert" ON "public"."projet_musique_berceaux" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceaux_read" ON "public"."projet_musique_berceaux" FOR SELECT USING ("public"."can_read_outil"("project_id", 'musiques'::"text"));



CREATE POLICY "projet_musique_berceaux_update" ON "public"."projet_musique_berceaux" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'musiques'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'musiques'::"text"));



ALTER TABLE "public"."projet_musique_comments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_musique_livrable_link" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_musique_notes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_musique_propositions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_musique_tags" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."projet_phases" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_phases_scoped_read" ON "public"."projet_phases" FOR SELECT USING ("public"."can_read_outil"("project_id", 'livrables'::"text"));



CREATE POLICY "projet_phases_scoped_write" ON "public"."projet_phases" USING ("public"."can_edit_outil"("project_id", 'livrables'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'livrables'::"text"));



ALTER TABLE "public"."projet_session_membres" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_session_membres_delete" ON "public"."projet_session_membres" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_sessions" "s"
  WHERE (("s"."id" = "projet_session_membres"."session_id") AND "public"."can_edit_outil"("s"."project_id", 'equipe'::"text")))));



CREATE POLICY "projet_session_membres_insert" ON "public"."projet_session_membres" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_sessions" "s"
  WHERE (("s"."id" = "projet_session_membres"."session_id") AND "public"."can_edit_outil"("s"."project_id", 'equipe'::"text")))));



CREATE POLICY "projet_session_membres_read" ON "public"."projet_session_membres" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."projet_sessions" "s"
  WHERE (("s"."id" = "projet_session_membres"."session_id") AND "public"."can_read_outil"("s"."project_id", 'equipe'::"text")))));



CREATE POLICY "projet_session_membres_update" ON "public"."projet_session_membres" FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM "public"."projet_sessions" "s"
  WHERE (("s"."id" = "projet_session_membres"."session_id") AND "public"."can_edit_outil"("s"."project_id", 'equipe'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."projet_sessions" "s"
  WHERE (("s"."id" = "projet_session_membres"."session_id") AND "public"."can_edit_outil"("s"."project_id", 'equipe'::"text")))));



ALTER TABLE "public"."projet_sessions" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "projet_sessions_delete" ON "public"."projet_sessions" FOR DELETE USING ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_sessions_insert" ON "public"."projet_sessions" FOR INSERT WITH CHECK ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_sessions_read" ON "public"."projet_sessions" FOR SELECT USING ("public"."can_read_outil"("project_id", 'equipe'::"text"));



CREATE POLICY "projet_sessions_update" ON "public"."projet_sessions" FOR UPDATE USING ("public"."can_edit_outil"("project_id", 'equipe'::"text")) WITH CHECK ("public"."can_edit_outil"("project_id", 'equipe'::"text"));



ALTER TABLE "public"."push_tokens" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "push_tokens_delete_own" ON "public"."push_tokens" FOR DELETE USING (("auth"."uid"() = "user_id"));



CREATE POLICY "push_tokens_insert_own" ON "public"."push_tokens" FOR INSERT WITH CHECK (("auth"."uid"() = "user_id"));



CREATE POLICY "push_tokens_select_own" ON "public"."push_tokens" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "push_tokens_update_own" ON "public"."push_tokens" FOR UPDATE USING (("auth"."uid"() = "user_id"));



ALTER TABLE "public"."user_settings" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_settings_insert_own" ON "public"."user_settings" FOR INSERT WITH CHECK (("auth"."uid"() = "user_id"));



CREATE POLICY "user_settings_select_own" ON "public"."user_settings" FOR SELECT USING (("auth"."uid"() = "user_id"));



CREATE POLICY "user_settings_update_own" ON "public"."user_settings" FOR UPDATE USING (("auth"."uid"() = "user_id"));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis_audit";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis_categories";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis_lines";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis_public_events";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."devis_signatures";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."feedback_attachments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."feedback_comments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."feedback_tickets";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."livrable_blocks";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."livrable_etapes";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_blocks";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_item_comments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_item_loueurs";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_items";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_listes";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_version_attachments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."matos_versions";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."notifications";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."plans_canvas_comments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_artistes";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_contenu_events";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_contenu_refs";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_contenus";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_deroule_creneau_membres";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_deroule_creneaux";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_deroule_lanes";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_deroules";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_livrable_config";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_logistique_nuits";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_logistique_repas";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_logistique_trajets";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_membres";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_moodboard_cards";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_moodboard_comments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_moodboard_reactions";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_moodboard_sections";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_moodboard_tags";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_autorisation_events";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_autorisations";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_berceau_blocs";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_comments";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_livrable_link";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_notes";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_propositions";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_musique_tags";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."projet_phases";






GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";














































































































































































REVOKE ALL ON FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_check_authed_gate_edit"("p_version_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_check_authed_user_name"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_check_authed_user_name"() TO "anon";
GRANT ALL ON FUNCTION "public"."_check_authed_user_name"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."_check_authed_user_name"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_check_fetch_bundle"("p_version_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_check_token_get_phase"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_check_token_get_phase"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_check_token_get_phase"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_check_token_get_phase"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_check_token_get_version_id"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_check_token_get_version_id"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_check_token_get_version_id"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_check_token_get_version_id"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text", "p_need_edit" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text", "p_need_edit" boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text", "p_need_edit" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."_contenus_share_resolve"("p_token" "text", "p_password" "text", "p_need_edit" boolean) TO "service_role";



GRANT ALL ON FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_creneau_users"("p_creneau_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_deroule_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_deroule_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_deroule_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_deroule_share_resolve"("p_token" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."_embauche_fiche_notifier"() TO "anon";
GRANT ALL ON FUNCTION "public"."_embauche_fiche_notifier"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."_embauche_fiche_notifier"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_embauche_fiche_resolve"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_embauche_piece_depot_ok"("p_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_embauche_piece_org"("p_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_embauche_piece_org"("p_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_embauche_piece_org"("p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_embauche_piece_org"("p_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."_embauche_piece_token_id"("p_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_embauche_piece_token_id"("p_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_embauche_piece_token_id"("p_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_equipe_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_equipe_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_equipe_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_equipe_share_resolve"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_logistique_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_logistique_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_logistique_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_logistique_share_resolve"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_matos_active_version"("p_project" "uuid", "p_liste" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_matos_liste_principale"("p_project" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_matos_photo_enforce_limit"("p_item_id" "uuid", "p_block_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_matos_photo_resolve_anchor"("p_item_id" "uuid", "p_block_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_matos_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_matos_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_matos_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_matos_share_resolve"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_musique_autor_share_resolve"("p_token" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."_plans_on_organisation_insert"() TO "anon";
GRANT ALL ON FUNCTION "public"."_plans_on_organisation_insert"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."_plans_on_organisation_insert"() TO "service_role";



GRANT ALL ON FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_plans_seed_default_categories"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_plans_share_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_plans_share_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_plans_share_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_plans_share_resolve"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_plans_storage_can_anon_access"("p_path" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_project_share_bump"("p_token" "text", "p_page" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_project_share_token_resolve"("p_token" "text", "p_page" "text", "p_password" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_push_creneau"("p_user_ids" "uuid"[], "p_type" "text", "p_titre" "text", "p_corps" "text", "p_creneau_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."_share_token_resolve"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."_share_token_resolve"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."_share_token_resolve"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."_share_token_resolve"("p_token" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."auto_attach_creator_to_project"() TO "anon";
GRANT ALL ON FUNCTION "public"."auto_attach_creator_to_project"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."auto_attach_creator_to_project"() TO "service_role";



GRANT ALL ON FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_edit_outil"("pid" "uuid", "outil" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_read_outil"("pid" "uuid", "outil" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."can_see_project"("pid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."can_see_project"("pid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_see_project"("pid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."can_see_project_finance"("pid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."can_see_project_finance"("pid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_see_project_finance"("pid" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_add_comment"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text", "p_user_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_add_comment_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_body" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_add_item"("p_token" "text", "p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_user_name" "text", "p_loueur_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_add_item_authed"("p_block_id" "uuid", "p_designation" "text", "p_quantite" integer, "p_loueur_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_close_essais"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_close_essais_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_close_rendu"("p_token" "text", "p_user_name" "text", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_close_rendu_authed"("p_version_id" "uuid", "p_archive_path" "text", "p_archive_filename" "text", "p_archive_size_bytes" bigint, "p_archive_mime" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_delete_additif"("p_token" "text", "p_item_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_delete_additif_authed"("p_item_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_flag"("p_token" "text", "p_item_id" "uuid", "p_flag" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_flag_authed"("p_item_id" "uuid", "p_flag" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_removed"("p_token" "text", "p_item_id" "uuid", "p_removed" boolean, "p_reason" "text", "p_user_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_removed_authed"("p_item_id" "uuid", "p_removed" boolean, "p_reason" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback"("p_token" "text", "p_user_name" "text", "p_body" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_authed"("p_version_id" "uuid", "p_body" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur"("p_token" "text", "p_user_name" "text", "p_loueur_id" "uuid", "p_body" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_set_rendu_feedback_loueur_authed"("p_version_id" "uuid", "p_loueur_id" "uuid", "p_body" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_toggle"("p_token" "text", "p_item_id" "uuid", "p_user_name" "text", "p_phase" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_action_toggle_authed"("p_item_id" "uuid", "p_phase" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_delete_photo"("p_token" "text", "p_photo_id" "uuid", "p_user_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_delete_photo_authed"("p_photo_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_session_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_session_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_session_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_session_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_session_fetch_authed"("p_version_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_update_photo_caption"("p_token" "text", "p_photo_id" "uuid", "p_caption" "text", "p_user_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_update_photo_caption_authed"("p_photo_id" "uuid", "p_caption" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_upload_photo"("p_token" "text", "p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text", "p_user_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."check_upload_photo_authed"("p_item_id" "uuid", "p_block_id" "uuid", "p_kind" "text", "p_storage_path" "text", "p_mime_type" "text", "p_size_bytes" bigint, "p_width" integer, "p_height" integer, "p_caption" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."clone_metier_template"("source_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."clone_metier_template"("source_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."clone_metier_template"("source_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text", "p_client_id" "uuid", "p_types_projet" "text"[], "p_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text", "p_client_id" "uuid", "p_types_projet" "text"[], "p_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text", "p_client_id" "uuid", "p_types_projet" "text"[], "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_project_safe"("p_title" "text", "p_status" "text", "p_client_id" "uuid", "p_types_projet" "text"[], "p_user_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."current_user_role"() TO "anon";
GRANT ALL ON FUNCTION "public"."current_user_role"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."current_user_role"() TO "service_role";



GRANT ALL ON FUNCTION "public"."devis_log_change"() TO "anon";
GRANT ALL ON FUNCTION "public"."devis_log_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."devis_log_change"() TO "service_role";



GRANT ALL ON FUNCTION "public"."devis_stamp_status_dates"() TO "anon";
GRANT ALL ON FUNCTION "public"."devis_stamp_status_dates"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."devis_stamp_status_dates"() TO "service_role";



GRANT ALL ON FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_cout_readable"("e_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."embauche_dossier_editable"("d_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_dossier_editable"("d_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_dossier_editable"("d_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."embauche_dossier_readable"("d_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_dossier_readable"("d_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_dossier_readable"("d_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_fiche_appliquer"("p_fiche_id" "uuid", "p_contact_id" "uuid", "p_champs" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_fiche_contexte"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_fiche_soumettre"("p_token" "text", "p_fiche" "jsonb") TO "service_role";



GRANT ALL ON FUNCTION "public"."embauche_seed_cout"() TO "anon";
GRANT ALL ON FUNCTION "public"."embauche_seed_cout"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."embauche_seed_cout"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_user_org_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_user_org_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_org_id"() TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "service_role";



GRANT ALL ON FUNCTION "public"."has_finance_role"() TO "anon";
GRANT ALL ON FUNCTION "public"."has_finance_role"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."has_finance_role"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_admin"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_admin"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_internal"() TO "anon";
GRANT ALL ON FUNCTION "public"."is_internal"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_internal"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_project_member"("pid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_project_member"("pid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_project_member"("pid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."mark_invitation_accepted"() TO "anon";
GRANT ALL ON FUNCTION "public"."mark_invitation_accepted"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."mark_invitation_accepted"() TO "service_role";



GRANT ALL ON FUNCTION "public"."notify_devis_modified"() TO "anon";
GRANT ALL ON FUNCTION "public"."notify_devis_modified"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."notify_devis_modified"() TO "service_role";



GRANT ALL ON FUNCTION "public"."notify_musique_autor_rp"() TO "anon";
GRANT ALL ON FUNCTION "public"."notify_musique_autor_rp"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."notify_musique_autor_rp"() TO "service_role";



GRANT ALL ON FUNCTION "public"."planning_views_enforce_single_default"() TO "anon";
GRANT ALL ON FUNCTION "public"."planning_views_enforce_single_default"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."planning_views_enforce_single_default"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projects_guard_admin_cols"() TO "anon";
GRANT ALL ON FUNCTION "public"."projects_guard_admin_cols"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projects_guard_admin_cols"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_auto_sort_order"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_deroule_creneaux_check_lane_deroule"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_deroules_touch_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_deroules_touch_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_deroules_touch_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_membres_sessions_touch_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_membres_sessions_touch_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_membres_sessions_touch_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_session_membres_check_same_project"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_session_membres_check_same_project"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_session_membres_check_same_project"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_session_membres_set_project_id"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_session_membres_set_project_id"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_session_membres_set_project_id"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_session_membres_touch_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_session_membres_touch_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_session_membres_touch_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_sessions_auto_sort_order"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_sessions_auto_sort_order"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_sessions_auto_sort_order"() TO "service_role";



GRANT ALL ON FUNCTION "public"."projet_sessions_touch_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."projet_sessions_touch_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."projet_sessions_touch_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."reopen_matos_version"("p_version_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."reopen_matos_version_rendu"("p_version_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_deroule_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_deroule_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_deroule_share_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_equipe_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_equipe_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_equipe_share_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_ical_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_ical_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_ical_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_livrable_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_livrable_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_livrable_share_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_matos_check_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_matos_check_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_matos_check_token"("p_token_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_matos_share_token"("p_token_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_plans_share_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."revoke_project_share_token"("p_token_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."revoke_project_share_token"("p_token_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."revoke_project_share_token"("p_token_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."seed_default_planning_views_for_project"("p_project_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."seed_default_planning_views_for_project"("p_project_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."seed_default_planning_views_for_project"("p_project_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."seed_event_types_for_org"("p_org_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."seed_event_types_for_org"("p_org_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."seed_event_types_for_org"("p_org_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_contenus_share_password"("p_token_id" "uuid", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_project_share_password"("p_token_id" "uuid", "p_password" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_add_ref"("p_token" "text", "p_password" "text", "p_kind" "text", "p_valeur" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_comment"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_body" "text", "p_author_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_create"("p_token" "text", "p_password" "text", "p_payload" "jsonb", "p_author_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_delete"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_contenus_update"("p_token" "text", "p_password" "text", "p_contenu_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_deroule_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_deroule_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_deroule_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_deroule_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_deroule_set_creneau_statut"("p_token" "text", "p_creneau_id" "uuid", "p_statut" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_equipe_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_equipe_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_equipe_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_equipe_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_livrables_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_livrables_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_livrables_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_livrables_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_logistique_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_logistique_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_logistique_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_logistique_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_matos_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_matos_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_matos_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_matos_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_musique_autor_comment"("p_token" "text", "p_link_id" "uuid", "p_body" "text", "p_author_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_musique_autor_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_musique_autor_update"("p_token" "text", "p_link_id" "uuid", "p_patch" "jsonb", "p_author_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_plans_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_plans_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_plans_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_plans_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_deroule_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_equipe_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_livrables_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_logistique_v0_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_materiel_fetch"("p_token" "text", "p_password" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."share_projet_plans_fetch"("p_token" "text", "p_password" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."touch_embauches"() TO "anon";
GRANT ALL ON FUNCTION "public"."touch_embauches"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."touch_embauches"() TO "service_role";



GRANT ALL ON FUNCTION "public"."touch_musique_berceau"() TO "anon";
GRANT ALL ON FUNCTION "public"."touch_musique_berceau"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."touch_musique_berceau"() TO "service_role";



GRANT ALL ON FUNCTION "public"."touch_projet_contenus"() TO "anon";
GRANT ALL ON FUNCTION "public"."touch_projet_contenus"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."touch_projet_contenus"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_creneau_membre_assigne"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_creneau_membre_assigne"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_creneau_membre_assigne"() TO "service_role";



GRANT ALL ON FUNCTION "public"."trg_creneau_update"() TO "anon";
GRANT ALL ON FUNCTION "public"."trg_creneau_update"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."trg_creneau_update"() TO "service_role";



GRANT ALL ON FUNCTION "public"."unaccent"("text") TO "postgres";
GRANT ALL ON FUNCTION "public"."unaccent"("text") TO "anon";
GRANT ALL ON FUNCTION "public"."unaccent"("text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."unaccent"("text") TO "service_role";



GRANT ALL ON FUNCTION "public"."unaccent"("regdictionary", "text") TO "postgres";
GRANT ALL ON FUNCTION "public"."unaccent"("regdictionary", "text") TO "anon";
GRANT ALL ON FUNCTION "public"."unaccent"("regdictionary", "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."unaccent"("regdictionary", "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."unaccent_init"("internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."unaccent_init"("internal") TO "anon";
GRANT ALL ON FUNCTION "public"."unaccent_init"("internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."unaccent_init"("internal") TO "service_role";



GRANT ALL ON FUNCTION "public"."unaccent_lexize"("internal", "internal", "internal", "internal") TO "postgres";
GRANT ALL ON FUNCTION "public"."unaccent_lexize"("internal", "internal", "internal", "internal") TO "anon";
GRANT ALL ON FUNCTION "public"."unaccent_lexize"("internal", "internal", "internal", "internal") TO "authenticated";
GRANT ALL ON FUNCTION "public"."unaccent_lexize"("internal", "internal", "internal", "internal") TO "service_role";
























GRANT ALL ON TABLE "public"."app_settings" TO "anon";
GRANT ALL ON TABLE "public"."app_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."app_settings" TO "service_role";



GRANT ALL ON TABLE "public"."budget_reel" TO "anon";
GRANT ALL ON TABLE "public"."budget_reel" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_reel" TO "service_role";



GRANT ALL ON TABLE "public"."call_sheet_lignes" TO "anon";
GRANT ALL ON TABLE "public"."call_sheet_lignes" TO "authenticated";
GRANT ALL ON TABLE "public"."call_sheet_lignes" TO "service_role";



GRANT ALL ON TABLE "public"."call_sheets" TO "anon";
GRANT ALL ON TABLE "public"."call_sheets" TO "authenticated";
GRANT ALL ON TABLE "public"."call_sheets" TO "service_role";



GRANT ALL ON TABLE "public"."clients" TO "anon";
GRANT ALL ON TABLE "public"."clients" TO "authenticated";
GRANT ALL ON TABLE "public"."clients" TO "service_role";



GRANT ALL ON TABLE "public"."contacts" TO "anon";
GRANT ALL ON TABLE "public"."contacts" TO "authenticated";
GRANT ALL ON TABLE "public"."contacts" TO "service_role";



GRANT ALL ON TABLE "public"."contenus_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."contenus_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."contenus_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."cotisation_config" TO "anon";
GRANT ALL ON TABLE "public"."cotisation_config" TO "authenticated";
GRANT ALL ON TABLE "public"."cotisation_config" TO "service_role";



GRANT ALL ON TABLE "public"."crew_members" TO "anon";
GRANT ALL ON TABLE "public"."crew_members" TO "authenticated";
GRANT ALL ON TABLE "public"."crew_members" TO "service_role";



GRANT ALL ON TABLE "public"."deroule_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."deroule_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."deroule_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."devis" TO "anon";
GRANT ALL ON TABLE "public"."devis" TO "authenticated";
GRANT ALL ON TABLE "public"."devis" TO "service_role";



GRANT ALL ON TABLE "public"."devis_audit" TO "anon";
GRANT ALL ON TABLE "public"."devis_audit" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_audit" TO "service_role";



GRANT ALL ON TABLE "public"."devis_audit_seen" TO "anon";
GRANT ALL ON TABLE "public"."devis_audit_seen" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_audit_seen" TO "service_role";



GRANT ALL ON TABLE "public"."devis_categories" TO "anon";
GRANT ALL ON TABLE "public"."devis_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_categories" TO "service_role";



GRANT ALL ON TABLE "public"."devis_ligne_membres" TO "anon";
GRANT ALL ON TABLE "public"."devis_ligne_membres" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_ligne_membres" TO "service_role";



GRANT ALL ON TABLE "public"."devis_lines" TO "anon";
GRANT ALL ON TABLE "public"."devis_lines" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_lines" TO "service_role";



GRANT ALL ON TABLE "public"."devis_lots" TO "anon";
GRANT ALL ON TABLE "public"."devis_lots" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_lots" TO "service_role";



GRANT ALL ON TABLE "public"."devis_public_events" TO "anon";
GRANT ALL ON TABLE "public"."devis_public_events" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_public_events" TO "service_role";



GRANT ALL ON TABLE "public"."devis_signatures" TO "anon";
GRANT ALL ON TABLE "public"."devis_signatures" TO "authenticated";
GRANT ALL ON TABLE "public"."devis_signatures" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_couts" TO "anon";
GRANT ALL ON TABLE "public"."embauche_couts" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_couts" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_dossiers" TO "anon";
GRANT ALL ON TABLE "public"."embauche_dossiers" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_dossiers" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_fiche_tokens" TO "anon";
GRANT ALL ON TABLE "public"."embauche_fiche_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_fiche_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_fiches" TO "anon";
GRANT ALL ON TABLE "public"."embauche_fiches" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_fiches" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_frais" TO "anon";
GRANT ALL ON TABLE "public"."embauche_frais" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_frais" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_jours" TO "anon";
GRANT ALL ON TABLE "public"."embauche_jours" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_jours" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_majorations" TO "anon";
GRANT ALL ON TABLE "public"."embauche_majorations" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_majorations" TO "service_role";



GRANT ALL ON TABLE "public"."embauche_params" TO "anon";
GRANT ALL ON TABLE "public"."embauche_params" TO "authenticated";
GRANT ALL ON TABLE "public"."embauche_params" TO "service_role";



GRANT ALL ON TABLE "public"."embauches" TO "anon";
GRANT ALL ON TABLE "public"."embauches" TO "authenticated";
GRANT ALL ON TABLE "public"."embauches" TO "service_role";



GRANT ALL ON TABLE "public"."equipe_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."equipe_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."equipe_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."event_devis_lines" TO "anon";
GRANT ALL ON TABLE "public"."event_devis_lines" TO "authenticated";
GRANT ALL ON TABLE "public"."event_devis_lines" TO "service_role";



GRANT ALL ON TABLE "public"."event_members" TO "anon";
GRANT ALL ON TABLE "public"."event_members" TO "authenticated";
GRANT ALL ON TABLE "public"."event_members" TO "service_role";



GRANT ALL ON TABLE "public"."event_types" TO "anon";
GRANT ALL ON TABLE "public"."event_types" TO "authenticated";
GRANT ALL ON TABLE "public"."event_types" TO "service_role";



GRANT ALL ON TABLE "public"."events" TO "anon";
GRANT ALL ON TABLE "public"."events" TO "authenticated";
GRANT ALL ON TABLE "public"."events" TO "service_role";



GRANT ALL ON TABLE "public"."factures" TO "anon";
GRANT ALL ON TABLE "public"."factures" TO "authenticated";
GRANT ALL ON TABLE "public"."factures" TO "service_role";



GRANT ALL ON TABLE "public"."feedback_attachments" TO "anon";
GRANT ALL ON TABLE "public"."feedback_attachments" TO "authenticated";
GRANT ALL ON TABLE "public"."feedback_attachments" TO "service_role";



GRANT ALL ON TABLE "public"."feedback_comments" TO "anon";
GRANT ALL ON TABLE "public"."feedback_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."feedback_comments" TO "service_role";



GRANT ALL ON TABLE "public"."feedback_tickets" TO "anon";
GRANT ALL ON TABLE "public"."feedback_tickets" TO "authenticated";
GRANT ALL ON TABLE "public"."feedback_tickets" TO "service_role";



GRANT ALL ON TABLE "public"."fournisseurs" TO "anon";
GRANT ALL ON TABLE "public"."fournisseurs" TO "authenticated";
GRANT ALL ON TABLE "public"."fournisseurs" TO "service_role";



GRANT ALL ON TABLE "public"."grille_cc" TO "anon";
GRANT ALL ON TABLE "public"."grille_cc" TO "authenticated";
GRANT ALL ON TABLE "public"."grille_cc" TO "service_role";



GRANT ALL ON TABLE "public"."ical_tokens" TO "anon";
GRANT ALL ON TABLE "public"."ical_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."ical_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."invitations_log" TO "anon";
GRANT ALL ON TABLE "public"."invitations_log" TO "authenticated";
GRANT ALL ON TABLE "public"."invitations_log" TO "service_role";



GRANT ALL ON TABLE "public"."jours_tournage" TO "anon";
GRANT ALL ON TABLE "public"."jours_tournage" TO "authenticated";
GRANT ALL ON TABLE "public"."jours_tournage" TO "service_role";



GRANT ALL ON TABLE "public"."livrable_blocks" TO "anon";
GRANT ALL ON TABLE "public"."livrable_blocks" TO "authenticated";
GRANT ALL ON TABLE "public"."livrable_blocks" TO "service_role";



GRANT ALL ON TABLE "public"."livrable_etapes" TO "anon";
GRANT ALL ON TABLE "public"."livrable_etapes" TO "authenticated";
GRANT ALL ON TABLE "public"."livrable_etapes" TO "service_role";



GRANT ALL ON TABLE "public"."livrable_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."livrable_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."livrable_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."livrable_versions" TO "anon";
GRANT ALL ON TABLE "public"."livrable_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."livrable_versions" TO "service_role";



GRANT ALL ON TABLE "public"."livrables" TO "anon";
GRANT ALL ON TABLE "public"."livrables" TO "authenticated";
GRANT ALL ON TABLE "public"."livrables" TO "service_role";



GRANT ALL ON TABLE "public"."locations" TO "anon";
GRANT ALL ON TABLE "public"."locations" TO "authenticated";
GRANT ALL ON TABLE "public"."locations" TO "service_role";



GRANT ALL ON TABLE "public"."logistique_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."logistique_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."logistique_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."materiel_bdd" TO "anon";
GRANT ALL ON TABLE "public"."materiel_bdd" TO "authenticated";
GRANT ALL ON TABLE "public"."materiel_bdd" TO "service_role";



GRANT ALL ON TABLE "public"."matos_blocks" TO "anon";
GRANT ALL ON TABLE "public"."matos_blocks" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_blocks" TO "service_role";



GRANT ALL ON TABLE "public"."matos_check_tokens" TO "anon";
GRANT ALL ON TABLE "public"."matos_check_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_check_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."matos_item_comments" TO "anon";
GRANT ALL ON TABLE "public"."matos_item_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_item_comments" TO "service_role";



GRANT ALL ON TABLE "public"."matos_item_loueurs" TO "anon";
GRANT ALL ON TABLE "public"."matos_item_loueurs" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_item_loueurs" TO "service_role";



GRANT ALL ON TABLE "public"."matos_item_photos" TO "anon";
GRANT ALL ON TABLE "public"."matos_item_photos" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_item_photos" TO "service_role";



GRANT ALL ON TABLE "public"."matos_items" TO "anon";
GRANT ALL ON TABLE "public"."matos_items" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_items" TO "service_role";



GRANT ALL ON TABLE "public"."matos_list_templates" TO "anon";
GRANT ALL ON TABLE "public"."matos_list_templates" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_list_templates" TO "service_role";



GRANT ALL ON TABLE "public"."matos_listes" TO "anon";
GRANT ALL ON TABLE "public"."matos_listes" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_listes" TO "service_role";



GRANT ALL ON TABLE "public"."matos_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."matos_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."matos_version_attachments" TO "anon";
GRANT ALL ON TABLE "public"."matos_version_attachments" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_version_attachments" TO "service_role";



GRANT ALL ON TABLE "public"."matos_version_loueur_infos" TO "anon";
GRANT ALL ON TABLE "public"."matos_version_loueur_infos" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_version_loueur_infos" TO "service_role";



GRANT ALL ON TABLE "public"."matos_versions" TO "anon";
GRANT ALL ON TABLE "public"."matos_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."matos_versions" TO "service_role";



GRANT ALL ON TABLE "public"."metier_template_permissions" TO "anon";
GRANT ALL ON TABLE "public"."metier_template_permissions" TO "authenticated";
GRANT ALL ON TABLE "public"."metier_template_permissions" TO "service_role";



GRANT ALL ON TABLE "public"."metiers_template" TO "anon";
GRANT ALL ON TABLE "public"."metiers_template" TO "authenticated";
GRANT ALL ON TABLE "public"."metiers_template" TO "service_role";



GRANT ALL ON TABLE "public"."minimas_convention" TO "anon";
GRANT ALL ON TABLE "public"."minimas_convention" TO "authenticated";
GRANT ALL ON TABLE "public"."minimas_convention" TO "service_role";



GRANT ALL ON TABLE "public"."minimas_etsce" TO "anon";
GRANT ALL ON TABLE "public"."minimas_etsce" TO "authenticated";
GRANT ALL ON TABLE "public"."minimas_etsce" TO "service_role";



GRANT ALL ON TABLE "public"."musique_autor_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."musique_autor_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."musique_autor_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."notifications" TO "anon";
GRANT ALL ON TABLE "public"."notifications" TO "authenticated";
GRANT ALL ON TABLE "public"."notifications" TO "service_role";



GRANT ALL ON TABLE "public"."org_settings" TO "anon";
GRANT ALL ON TABLE "public"."org_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."org_settings" TO "service_role";



GRANT ALL ON TABLE "public"."organisations" TO "anon";
GRANT ALL ON TABLE "public"."organisations" TO "authenticated";
GRANT ALL ON TABLE "public"."organisations" TO "service_role";



GRANT ALL ON TABLE "public"."outils_catalogue" TO "anon";
GRANT ALL ON TABLE "public"."outils_catalogue" TO "authenticated";
GRANT ALL ON TABLE "public"."outils_catalogue" TO "service_role";



GRANT ALL ON TABLE "public"."plan_categories" TO "anon";
GRANT ALL ON TABLE "public"."plan_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."plan_categories" TO "service_role";



GRANT ALL ON TABLE "public"."plan_versions" TO "anon";
GRANT ALL ON TABLE "public"."plan_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."plan_versions" TO "service_role";



GRANT ALL ON TABLE "public"."planning_items" TO "anon";
GRANT ALL ON TABLE "public"."planning_items" TO "authenticated";
GRANT ALL ON TABLE "public"."planning_items" TO "service_role";



GRANT ALL ON TABLE "public"."planning_phases" TO "anon";
GRANT ALL ON TABLE "public"."planning_phases" TO "authenticated";
GRANT ALL ON TABLE "public"."planning_phases" TO "service_role";



GRANT ALL ON TABLE "public"."planning_views" TO "anon";
GRANT ALL ON TABLE "public"."planning_views" TO "authenticated";
GRANT ALL ON TABLE "public"."planning_views" TO "service_role";



GRANT ALL ON TABLE "public"."plans" TO "anon";
GRANT ALL ON TABLE "public"."plans" TO "authenticated";
GRANT ALL ON TABLE "public"."plans" TO "service_role";



GRANT ALL ON TABLE "public"."plans_canvas" TO "anon";
GRANT ALL ON TABLE "public"."plans_canvas" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_canvas" TO "service_role";



GRANT ALL ON TABLE "public"."plans_canvas_comments" TO "anon";
GRANT ALL ON TABLE "public"."plans_canvas_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_canvas_comments" TO "service_role";



GRANT ALL ON TABLE "public"."plans_canvas_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."plans_canvas_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_canvas_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."plans_canvas_versions" TO "anon";
GRANT ALL ON TABLE "public"."plans_canvas_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_canvas_versions" TO "service_role";



GRANT ALL ON TABLE "public"."plans_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."plans_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."plans_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."produits_bdd" TO "anon";
GRANT ALL ON TABLE "public"."produits_bdd" TO "authenticated";
GRANT ALL ON TABLE "public"."produits_bdd" TO "service_role";



GRANT ALL ON TABLE "public"."profiles" TO "anon";
GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT ALL ON TABLE "public"."project_access" TO "anon";
GRANT ALL ON TABLE "public"."project_access" TO "authenticated";
GRANT ALL ON TABLE "public"."project_access" TO "service_role";



GRANT ALL ON TABLE "public"."project_access_permissions" TO "anon";
GRANT ALL ON TABLE "public"."project_access_permissions" TO "authenticated";
GRANT ALL ON TABLE "public"."project_access_permissions" TO "service_role";



GRANT ALL ON TABLE "public"."project_share_tokens" TO "anon";
GRANT ALL ON TABLE "public"."project_share_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."project_share_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."projects" TO "anon";
GRANT ALL ON TABLE "public"."projects" TO "authenticated";
GRANT ALL ON TABLE "public"."projects" TO "service_role";



GRANT ALL ON TABLE "public"."projet_artistes" TO "anon";
GRANT ALL ON TABLE "public"."projet_artistes" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_artistes" TO "service_role";



GRANT ALL ON TABLE "public"."projet_contenu_events" TO "anon";
GRANT ALL ON TABLE "public"."projet_contenu_events" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_contenu_events" TO "service_role";



GRANT ALL ON TABLE "public"."projet_contenu_refs" TO "anon";
GRANT ALL ON TABLE "public"."projet_contenu_refs" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_contenu_refs" TO "service_role";



GRANT ALL ON TABLE "public"."projet_contenus" TO "anon";
GRANT ALL ON TABLE "public"."projet_contenus" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_contenus" TO "service_role";



GRANT ALL ON TABLE "public"."projet_deroule_creneau_membres" TO "anon";
GRANT ALL ON TABLE "public"."projet_deroule_creneau_membres" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_deroule_creneau_membres" TO "service_role";



GRANT ALL ON TABLE "public"."projet_deroule_creneaux" TO "anon";
GRANT ALL ON TABLE "public"."projet_deroule_creneaux" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_deroule_creneaux" TO "service_role";



GRANT ALL ON TABLE "public"."projet_deroule_lanes" TO "anon";
GRANT ALL ON TABLE "public"."projet_deroule_lanes" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_deroule_lanes" TO "service_role";



GRANT ALL ON TABLE "public"."projet_deroules" TO "anon";
GRANT ALL ON TABLE "public"."projet_deroules" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_deroules" TO "service_role";



GRANT ALL ON TABLE "public"."projet_lieu_maps" TO "anon";
GRANT ALL ON TABLE "public"."projet_lieu_maps" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_lieu_maps" TO "service_role";



GRANT ALL ON TABLE "public"."projet_lieu_overlays" TO "anon";
GRANT ALL ON TABLE "public"."projet_lieu_overlays" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_lieu_overlays" TO "service_role";



GRANT ALL ON TABLE "public"."projet_lieu_pois" TO "anon";
GRANT ALL ON TABLE "public"."projet_lieu_pois" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_lieu_pois" TO "service_role";



GRANT ALL ON TABLE "public"."projet_livrable_config" TO "anon";
GRANT ALL ON TABLE "public"."projet_livrable_config" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_livrable_config" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_docs" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_docs" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_docs" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_hebergement_membres" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_hebergement_membres" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_hebergement_membres" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_hebergements" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_hebergements" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_hebergements" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_nuits" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_nuits" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_nuits" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_repas" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_repas" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_repas" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_trajets" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_trajets" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_trajets" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_v0_documents" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_v0_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_v0_documents" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_v0_entries" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_v0_entries" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_v0_entries" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_v0_global" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_v0_global" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_v0_global" TO "service_role";



GRANT ALL ON TABLE "public"."projet_logistique_v0_global_documents" TO "anon";
GRANT ALL ON TABLE "public"."projet_logistique_v0_global_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_logistique_v0_global_documents" TO "service_role";



GRANT ALL ON TABLE "public"."projet_membres" TO "anon";
GRANT ALL ON TABLE "public"."projet_membres" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_membres" TO "service_role";



GRANT ALL ON TABLE "public"."projet_moodboard_cards" TO "anon";
GRANT ALL ON TABLE "public"."projet_moodboard_cards" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_moodboard_cards" TO "service_role";



GRANT ALL ON TABLE "public"."projet_moodboard_comments" TO "anon";
GRANT ALL ON TABLE "public"."projet_moodboard_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_moodboard_comments" TO "service_role";



GRANT ALL ON TABLE "public"."projet_moodboard_reactions" TO "anon";
GRANT ALL ON TABLE "public"."projet_moodboard_reactions" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_moodboard_reactions" TO "service_role";



GRANT ALL ON TABLE "public"."projet_moodboard_sections" TO "anon";
GRANT ALL ON TABLE "public"."projet_moodboard_sections" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_moodboard_sections" TO "service_role";



GRANT ALL ON TABLE "public"."projet_moodboard_tags" TO "anon";
GRANT ALL ON TABLE "public"."projet_moodboard_tags" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_moodboard_tags" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_autorisation_events" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_autorisation_events" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_autorisation_events" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_autorisations" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_autorisations" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_autorisations" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_berceau_blocs" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_berceau_blocs" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_berceau_blocs" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_berceaux" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_berceaux" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_berceaux" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_comments" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_comments" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_livrable_link" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_livrable_link" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_livrable_link" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_notes" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_notes" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_notes" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_propositions" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_propositions" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_propositions" TO "service_role";



GRANT ALL ON TABLE "public"."projet_musique_tags" TO "anon";
GRANT ALL ON TABLE "public"."projet_musique_tags" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_musique_tags" TO "service_role";



GRANT ALL ON TABLE "public"."projet_phases" TO "anon";
GRANT ALL ON TABLE "public"."projet_phases" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_phases" TO "service_role";



GRANT ALL ON TABLE "public"."projet_session_membres" TO "anon";
GRANT ALL ON TABLE "public"."projet_session_membres" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_session_membres" TO "service_role";



GRANT ALL ON TABLE "public"."projet_sessions" TO "anon";
GRANT ALL ON TABLE "public"."projet_sessions" TO "authenticated";
GRANT ALL ON TABLE "public"."projet_sessions" TO "service_role";



GRANT ALL ON TABLE "public"."push_tokens" TO "anon";
GRANT ALL ON TABLE "public"."push_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."push_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."user_settings" TO "anon";
GRANT ALL ON TABLE "public"."user_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."user_settings" TO "service_role";



GRANT ALL ON TABLE "public"."v_compta_factures" TO "anon";
GRANT ALL ON TABLE "public"."v_compta_factures" TO "authenticated";
GRANT ALL ON TABLE "public"."v_compta_factures" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































