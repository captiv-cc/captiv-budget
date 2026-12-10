-- ============================================================================
-- Dix policies de stockage étaient mortes depuis toujours.
--
-- Même piège que les pièces jointes des embauches, corrigé le 10/12 : une
-- policy ouverte à `anon` interrogeait directement matos_check_tokens,
-- project_share_tokens ou projet_logistique_v0_entries, dont la RLS exclut
-- `anon`. La sous-requête renvoie zéro ligne, la condition est donc toujours
-- fausse, et le refus est silencieux.
--
-- Démontré sur une copie locale : avec un jeton valide et non révoqué, la
-- condition exacte de la policy vaut `true` pour postgres et `false` pour anon.
--
-- Ce ne sont pas des failles, ça échoue du bon côté. Ce sont des
-- fonctionnalités qui ne marchent pas :
--   - sur un lien de check matériel, le visiteur ne voit pas les photos des
--     articles, ne peut pas en déposer, ni joindre le bilan ou le bon de retour ;
--   - sur un lien de partage logistique, les documents joints ne s'ouvrent pas.
--
-- Le remède est le motif maison : une fonction SECURITY DEFINER qui ne renvoie
-- qu'un booléen, donc qui lit les jetons avec les droits de son propriétaire.
-- ============================================================================

BEGIN;

-- ── Cast uuid qui refuse au lieu de lever ───────────────────────────────────
-- Dans une policy, `'pas-un-uuid'::uuid` lève une erreur au lieu de refuser.
CREATE OR REPLACE FUNCTION public._uuid_ou_null(p_texte text) RETURNS uuid
  LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN COALESCE(p_texte, '') ~*
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN p_texte::uuid END;
$fn$;

-- ── Un jeton de check matériel vivant pour ce dossier ───────────────────────
CREATE OR REPLACE FUNCTION public._matos_check_token_ok(p_name text, p_phase text DEFAULT NULL)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, extensions AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM matos_check_tokens t
     WHERE t.version_id = _uuid_ou_null(split_part(COALESCE(p_name, ''), '/', 1))
       AND (p_phase IS NULL OR t.phase = p_phase)
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
  );
$fn$;

-- ── Un partage logistique vivant pour ce projet ─────────────────────────────
CREATE OR REPLACE FUNCTION public._logistique_partage_ok(p_project uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, extensions AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM project_share_tokens t
     WHERE t.project_id = p_project AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
       AND t.enabled_pages ? 'logistique_v0'
  ) OR EXISTS (
    SELECT 1 FROM logistique_share_tokens lt
     WHERE lt.project_id = p_project AND lt.revoked_at IS NULL
       AND (lt.expires_at IS NULL OR lt.expires_at > now())
  );
$fn$;

CREATE OR REPLACE FUNCTION public._logistique_doc_anon_ok(p_name text)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, extensions AS $fn$
  SELECT _logistique_partage_ok(_uuid_ou_null(split_part(COALESCE(p_name, ''), '/', 1)));
$fn$;

CREATE OR REPLACE FUNCTION public._logistique_v0_doc_anon_ok(p_name text)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, extensions AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM projet_logistique_v0_entries e
     WHERE e.id = _uuid_ou_null(split_part(COALESCE(p_name, ''), '/', 1))
       AND _logistique_partage_ok(e.project_id)
  );
$fn$;

-- ── Droits ──────────────────────────────────────────────────────────────────
-- PostgreSQL accorde nativement EXECUTE à PUBLIC sur toute nouvelle fonction,
-- et PUBLIC inclut anon. La migration du 10/12 n'avait retiré ce droit que sur
-- les fonctions existantes : chaque nouvelle fonction rouvre la porte.
--
-- ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC devrait
-- couper ce défaut. Essayé sur la base locale : sans effet, la fonction créée
-- juste après porte encore `=X/postgres`. On ne s'appuie donc pas dessus.
--
-- La règle devient : toute migration qui crée une fonction lui retire PUBLIC
-- explicitement, et `npm run test:db` refuse de passer si le compte dérive.

REVOKE EXECUTE ON FUNCTION public._uuid_ou_null(text)                FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._matos_check_token_ok(text, text)  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._logistique_partage_ok(uuid)       FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._logistique_doc_anon_ok(text)      FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._logistique_v0_doc_anon_ok(text)   FROM PUBLIC;

-- Seules les trois appelées depuis une policy ont besoin d'anon. Les deux
-- autres sont internes : appelées par une SECURITY DEFINER, donc exécutées
-- avec les droits du propriétaire.
GRANT EXECUTE ON FUNCTION public._matos_check_token_ok(text, text)   TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public._logistique_doc_anon_ok(text)       TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public._logistique_v0_doc_anon_ok(text)    TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public._uuid_ou_null(text)                 TO authenticated;
GRANT EXECUTE ON FUNCTION public._logistique_partage_ok(uuid)        TO authenticated;

-- ── Les dix policies, réécrites ─────────────────────────────────────────────
DROP POLICY IF EXISTS "matos-attachments read anon" ON storage.objects;
CREATE POLICY "matos-attachments read anon" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'matos-attachments' AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos-item-photos read anon" ON storage.objects;
CREATE POLICY "matos-item-photos read anon" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'matos-item-photos' AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos-item-photos insert anon" ON storage.objects;
CREATE POLICY "matos-item-photos insert anon" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (bucket_id = 'matos-item-photos' AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos-item-photos delete anon" ON storage.objects;
CREATE POLICY "matos-item-photos delete anon" ON storage.objects
  FOR DELETE TO anon
  USING (bucket_id = 'matos-item-photos' AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos_attachments_anon_insert_bilan" ON storage.objects;
CREATE POLICY "matos_attachments_anon_insert_bilan" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (bucket_id = 'matos-attachments'
          AND (storage.foldername(name))[2] = 'bilan'
          AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos_attachments_anon_update_bilan" ON storage.objects;
CREATE POLICY "matos_attachments_anon_update_bilan" ON storage.objects
  FOR UPDATE TO anon
  USING (bucket_id = 'matos-attachments'
     AND (storage.foldername(name))[2] = 'bilan'
     AND public._matos_check_token_ok(name));

DROP POLICY IF EXISTS "matos_attachments_anon_insert_bon_retour" ON storage.objects;
CREATE POLICY "matos_attachments_anon_insert_bon_retour" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (bucket_id = 'matos-attachments'
          AND (storage.foldername(name))[2] = 'bon-retour'
          AND public._matos_check_token_ok(name, 'rendu'));

DROP POLICY IF EXISTS "matos_attachments_anon_update_bon_retour" ON storage.objects;
CREATE POLICY "matos_attachments_anon_update_bon_retour" ON storage.objects
  FOR UPDATE TO anon
  USING (bucket_id = 'matos-attachments'
     AND (storage.foldername(name))[2] = 'bon-retour'
     AND public._matos_check_token_ok(name, 'rendu'));

DROP POLICY IF EXISTS "projet-logistique-docs read anon" ON storage.objects;
CREATE POLICY "projet-logistique-docs read anon" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'projet-logistique-docs' AND public._logistique_doc_anon_ok(name));

DROP POLICY IF EXISTS "projet-logistique-v0-docs read anon" ON storage.objects;
CREATE POLICY "projet-logistique-v0-docs read anon" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'projet-logistique-v0-docs' AND public._logistique_v0_doc_anon_ok(name));

COMMIT;
