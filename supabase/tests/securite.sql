-- ============================================================================
-- Tests de sécurité, à jouer sur une base locale montée depuis schema_prod.sql.
--
--   npm run test:db
--
-- Aucune dépendance (pas de pgTAP) : chaque test lève une exception et la
-- sortie reste lisible. Le fichier ne modifie rien.
-- ============================================================================

\set ON_ERROR_STOP on

-- ── 1. anon n'exécute que les fonctions de la liste blanche ────────────────
-- Les fonctions d'extension (unaccent) appartiennent à supabase_admin et ne
-- touchent aucune donnée : hors sujet.
DO $$
DECLARE attendu integer := 56; n integer; trop text;
BEGIN
  SELECT count(*), string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', E'\n    ' ORDER BY p.proname)
    INTO n, trop
    FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'public'
     AND p.proowner::regrole::text <> 'supabase_admin'
     AND has_function_privilege('anon', p.oid, 'EXECUTE');

  IF n <> attendu THEN
    RAISE EXCEPTION E'anon execute % fonctions au lieu de %.\n  Liste actuelle :\n    %', n, attendu, trop;
  END IF;
  RAISE NOTICE 'OK  anon execute exactement % fonctions (43 publiques + 10 aides de policy + 3 aides de storage)', attendu;
END $$;

-- ── 2. Toute fonction SECURITY DEFINER fige son search_path ────────────────
-- Sans ça, un schéma qui précède public dans le chemin de recherche permet de
-- détourner la fonction, qui s'exécute avec les droits de son propriétaire.
DO $$
DECLARE liste text; n integer;
BEGIN
  SELECT count(*), string_agg(p.proname, ', ' ORDER BY p.proname)
    INTO n, liste
    FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'public'
     AND p.prosecdef
     AND p.proowner::regrole::text <> 'supabase_admin'
     AND (p.proconfig IS NULL OR NOT EXISTS (
           SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'));

  IF n > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER sans search_path fige (%) : %', n, liste;
  END IF;
  RAISE NOTICE 'OK  toutes les SECURITY DEFINER figent leur search_path';
END $$;

-- ── 3. anon ne lit aucune table à données personnelles ─────────────────────
-- Le rôle est posé au niveau de la transaction, pas dans le bloc : un
-- SET ROLE suivi d'un RESET à l'intérieur d'un DO fait tomber le backend.
BEGIN;
SET LOCAL ROLE anon;
DO $$
DECLARE t text; n integer; ouvertes text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY['contacts','embauche_fiches','embauche_fiche_tokens',
                           'profiles','organisations','projects','embauches']
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
    IF n > 0 THEN
      ouvertes := ouvertes || t || ' (' || n || ' lignes) ';
    END IF;
  END LOOP;

  IF ouvertes <> '' THEN
    RAISE EXCEPTION 'anon lit des tables qui devraient lui etre fermees : %', ouvertes;
  END IF;
  RAISE NOTICE 'OK  anon ne lit aucune table a donnees personnelles';
END $$;
ROLLBACK;

-- ── 4. La RLS est active sur toutes les tables du schéma public ────────────
DO $$
DECLARE liste text; n integer;
BEGIN
  SELECT count(*), string_agg(c.relname, ', ' ORDER BY c.relname)
    INTO n, liste
    FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity;

  IF n > 0 THEN
    RAISE EXCEPTION 'tables sans RLS (%) : %', n, liste;
  END IF;
  RAISE NOTICE 'OK  RLS active sur toutes les tables';
END $$;

-- ── 5. Les gardes des policies de stockage répondent bien à un anonyme ─────
-- Le piège : une policy ouverte à anon qui interroge en direct une table dont
-- la RLS exclut anon renvoie toujours faux, en silence. Ici on pose un jeton
-- vivant, on se met en anon, et on exige un vrai `true`.
BEGIN;

INSERT INTO matos_listes (id, project_id, titre)
VALUES ('aaaa0000-0000-0000-0000-00000000000a',
        '33333333-3333-3333-3333-333333333333', 'Liste du test');
INSERT INTO matos_versions (id, project_id, matos_liste_id)
VALUES ('bbbb0000-0000-0000-0000-00000000000b',
        '33333333-3333-3333-3333-333333333333',
        'aaaa0000-0000-0000-0000-00000000000a');
INSERT INTO matos_check_tokens (token, version_id, phase)
VALUES ('jeton-du-test', 'bbbb0000-0000-0000-0000-00000000000b', 'rendu');

SET LOCAL ROLE anon;
DO $$
BEGIN
  IF NOT public._matos_check_token_ok('bbbb0000-0000-0000-0000-00000000000b/photo.jpg') THEN
    RAISE EXCEPTION 'un jeton vivant est refuse a anon : la policy storage est morte';
  END IF;
  IF public._matos_check_token_ok('bbbb0000-0000-0000-0000-00000000000b/x.pdf', 'essais') THEN
    RAISE EXCEPTION 'la phase n est pas verifiee';
  END IF;
  IF public._matos_check_token_ok('cccc0000-0000-0000-0000-00000000000c/photo.jpg') THEN
    RAISE EXCEPTION 'une version inconnue est acceptee';
  END IF;
  IF public._matos_check_token_ok('pas-un-uuid/photo.jpg') THEN
    RAISE EXCEPTION 'un chemin malforme est accepte';
  END IF;
  RAISE NOTICE 'OK  les gardes de storage repondent vrai a un jeton vivant';
END $$;

-- ── Les vues de public lisibles par anon ───────────────────────────────────
-- Le piège des privilèges nominatifs ne touche pas que les fonctions. La base
-- porte un ALTER DEFAULT PRIVILEGES du propriétaire qui accorde les droits
-- NOMINATIVEMENT, donc une vue créée sans REVOKE explicite est lisible, et
-- parfois inscriptible, par anon, dont la clé est publique.
--
-- Mesuré le 12/12/2026 : `v_compta_factures` porte `anon=arwdDxtm/postgres`.
-- Sa `security_invoker` limite les dégâts, mais le grant est faux. Ce cas
-- fige la situation au lieu de la laisser grandir : le compte ne monte pas
-- sans qu'on s'en aperçoive.
DO $$
DECLARE attendu integer := 1; n integer; liste text;
BEGIN
  SELECT count(*), string_agg(c.relname, ', ' ORDER BY c.relname)
    INTO n, liste
    FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public'
     AND c.relkind IN ('v', 'm')
     AND c.relowner::regrole::text <> 'supabase_admin'
     AND has_table_privilege('anon', c.oid, 'SELECT');

  IF n <> attendu THEN
    RAISE EXCEPTION E'anon lit % vues de public au lieu de %.\n  Liste actuelle :\n    %', n, attendu, liste;
  END IF;
  RAISE NOTICE 'OK  anon lit exactement % vue de public (v_compta_factures, anterieure et a reprendre)', attendu;
END $$;

ROLLBACK;
