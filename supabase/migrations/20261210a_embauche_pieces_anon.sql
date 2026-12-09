-- ════════════════════════════════════════════════════════════════════════════
-- EMBAUCHES — le dépôt de pièces en anonyme ne marchait pas
-- Date      : 2026-12-10
-- ════════════════════════════════════════════════════════════════════════════
--
-- La policy d'insertion du bucket `embauche-pieces` vérifiait le lien en
-- lisant `embauche_fiche_tokens` directement :
--
--   EXISTS (SELECT 1 FROM embauche_fiche_tokens t WHERE t.id = …)
--
-- Sauf que cette table a sa propre RLS, réservée aux admin et chargés de prod
-- de l'organisation. Pour un anonyme, le SELECT ne renvoie rien, l'EXISTS est
-- faux, et le dépôt est refusé. La policy se mordait la queue : elle demandait
-- à l'intermittent de prouver son droit en lisant une table qu'il n'a pas le
-- droit de lire.
--
-- La vérification passe donc par une fonction SECURITY DEFINER, qui voit la
-- table sans ouvrir sa lecture à personne : elle ne répond que oui ou non,
-- et ne dit rien du lien ni de son dossier.
--
-- Au passage, `split_part(name, '/', 1)::uuid` levait une exception sur un
-- chemin mal formé au lieu de refuser proprement. Le cast est maintenant
-- protégé par un test de forme.
--
-- Dépend de 20261209a_embauches_fiches.sql. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── Le premier segment du chemin, s'il ressemble à un UUID ─────────────────
CREATE OR REPLACE FUNCTION _embauche_piece_token_id(p_name text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $_embauche_piece_token_id$
  SELECT CASE
    WHEN split_part(COALESCE(p_name, ''), '/', 1)
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(p_name, '/', 1)::uuid
  END;
$_embauche_piece_token_id$;

-- ── Ce lien accepte-t-il encore un dépôt ? ─────────────────────────────────
-- SECURITY DEFINER : voit la table, n'en laisse rien filtrer. Un anonyme
-- apprend seulement que son propre lien marche, ce qu'il savait déjà.
CREATE OR REPLACE FUNCTION _embauche_piece_depot_ok(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $_embauche_piece_depot_ok$
  SELECT EXISTS (
    SELECT 1 FROM embauche_fiche_tokens t
     WHERE t.id = _embauche_piece_token_id(p_name)
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > now())
  );
$_embauche_piece_depot_ok$;

REVOKE ALL ON FUNCTION _embauche_piece_depot_ok(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION _embauche_piece_depot_ok(text) TO anon, authenticated;

-- ── À quelle organisation appartient cette pièce ? ─────────────────────────
-- Pour la lecture et la suppression côté Desk. Un lien révoqué ou expiré
-- compte toujours : ses pièces restent consultables tant qu'on ne les a pas
-- purgées.
CREATE OR REPLACE FUNCTION _embauche_piece_org(p_name text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $_embauche_piece_org$
  SELECT t.org_id FROM embauche_fiche_tokens t
   WHERE t.id = _embauche_piece_token_id(p_name);
$_embauche_piece_org$;

REVOKE ALL ON FUNCTION _embauche_piece_org(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION _embauche_piece_org(text) TO authenticated;

-- ── Les policies, réécrites ────────────────────────────────────────────────
DROP POLICY IF EXISTS "embauche-pieces insert anon" ON storage.objects;
DROP POLICY IF EXISTS "embauche-pieces read prod"   ON storage.objects;
DROP POLICY IF EXISTS "embauche-pieces delete prod" ON storage.objects;

CREATE POLICY "embauche-pieces insert anon"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'embauche-pieces'
    AND _embauche_piece_depot_ok(name)
  );

CREATE POLICY "embauche-pieces read prod"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'embauche-pieces'
    AND _embauche_piece_org(name) = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  );

CREATE POLICY "embauche-pieces delete prod"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'embauche-pieces'
    AND _embauche_piece_org(name) = get_user_org_id()
    AND (is_admin() OR current_user_role() = 'charge_prod')
  );

-- ── Le type MIME que l'iPhone ne déclare pas ───────────────────────────────
-- Une photo prise au téléphone arrive parfois sans type, et le navigateur
-- envoie alors application/octet-stream : le bucket refusait, sans dire
-- pourquoi. Le garde-fou utile est la taille, pas une liste de types qui
-- recale les photos qu'on veut justement recevoir.
UPDATE storage.buckets
   SET allowed_mime_types = NULL
 WHERE id = 'embauche-pieces';

COMMIT;

-- ════════════════════════════════════════════════════════════════════════════
-- VÉRIFICATIONS POST-MIGRATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- 1. Un lien vivant accepte un dépôt, un chemin bidon non :
--      SELECT _embauche_piece_depot_ok(
--        (SELECT id::text FROM embauche_fiche_tokens
--          WHERE revoked_at IS NULL LIMIT 1) || '/test.jpg');   -- true
--      SELECT _embauche_piece_depot_ok('nimporte/quoi.jpg');     -- false
--
-- 2. anon n'a que ce qu'il faut :
--      SELECT routine_name FROM information_schema.routine_privileges
--       WHERE grantee = 'anon' AND routine_name LIKE '%embauche%';
--      -- embauche_fiche_contexte, embauche_fiche_soumettre,
--      -- _embauche_piece_depot_ok
--
-- 3. Les policies pointent bien sur les fonctions :
--      SELECT policyname, with_check, qual FROM pg_policies
--       WHERE tablename = 'objects' AND policyname LIKE 'embauche-pieces%';
--
-- 4. Puis, pour de vrai : ouvrir un lien de fiche et déposer une photo.
-- ════════════════════════════════════════════════════════════════════════════
