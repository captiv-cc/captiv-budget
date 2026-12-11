-- Tests d'etancheite des factures hors projet.
--
-- La RLS de factures passait entierement par can_read_outil(project_id) et
-- can_edit_outil(project_id). Avec un project_id nul, ces fonctions rendent
-- faux : la facture disparaitrait pour tout le monde, sans erreur. Les
-- policies prennent donc deux branches, et la branche sans projet est
-- reservee aux admins de l'organisation. Decision de Hugo du 11/12/2026 :
-- une facture hors projet n'est rattachee a aucune equipe, donc aucune
-- equipe n'a de raison de la voir.
--
-- Cinq cas : la forme (colonnes, contraintes, roles des policies), que seul
-- le catalogue peut dire, puis le comportement, que le DML montre.
--
-- Le role est pose au niveau de la transaction : un SET ROLE suivi d'un
-- RESET a l'interieur d'un DO fait tomber le backend.
--
-- Idempotent : tout est annule a la fin.
\set ON_ERROR_STOP on
BEGIN;

-- ── Cas 1 : la forme des colonnes et des policies ───────────────────────────
DO $$
DECLARE
  v_projet_nullable text;
  v_org_nullable    text;
  v_suppr           text;
  n                 integer;
  mauvais           text;
BEGIN
  SELECT is_nullable INTO v_projet_nullable
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'factures'
     AND column_name = 'project_id';
  IF v_projet_nullable IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : la colonne public.factures.project_id n''existe pas.';
  END IF;
  IF v_projet_nullable <> 'YES' THEN
    RAISE EXCEPTION 'Cas 1 : factures.project_id est encore NOT NULL, une facture ne peut pas exister sans projet.';
  END IF;

  SELECT is_nullable INTO v_org_nullable
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'factures'
     AND column_name = 'org_id';
  IF v_org_nullable IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : la colonne public.factures.org_id n''existe pas.';
  END IF;
  IF v_org_nullable <> 'NO' THEN
    RAISE EXCEPTION 'Cas 1 : factures.org_id est nullable, donc une facture pourrait n''appartenir a personne.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'factures'
       AND column_name = 'client_id'
  ) THEN
    RAISE EXCEPTION 'Cas 1 : la colonne public.factures.client_id n''existe pas.';
  END IF;

  -- Un client supprime ne doit pas emporter ses factures.
  SELECT rc.delete_rule INTO v_suppr
    FROM information_schema.referential_constraints rc
    JOIN information_schema.key_column_usage k
      ON k.constraint_name = rc.constraint_name
     AND k.constraint_schema = rc.constraint_schema
   WHERE k.table_schema = 'public' AND k.table_name = 'factures'
     AND k.column_name = 'client_id';
  IF v_suppr IS DISTINCT FROM 'SET NULL' THEN
    RAISE EXCEPTION 'Cas 1 : factures.client_id devrait etre ON DELETE SET NULL, il est %.',
      coalesce(v_suppr, 'sans contrainte');
  END IF;

  -- Les deux policies sont reservees a authenticated. Avant cette migration
  -- elles etaient ouvertes a PUBLIC, donc a anon, et seul leur predicat les
  -- fermait : une seule serrure la ou CLAUDE.md en demande deux.
  SELECT count(*) INTO n
    FROM pg_policy WHERE polrelid = 'public.factures'::regclass;
  IF n <> 2 THEN
    RAISE EXCEPTION 'Cas 1 : factures devrait porter 2 policies, elle en porte %.', n;
  END IF;

  SELECT string_agg(polname, ', ' ORDER BY polname) INTO mauvais
    FROM pg_policy
   WHERE polrelid = 'public.factures'::regclass
     AND polroles IS DISTINCT FROM ARRAY['authenticated'::regrole]::oid[];
  IF mauvais IS NOT NULL THEN
    RAISE EXCEPTION 'Cas 1 : policies de factures non reservees a authenticated : %.', mauvais;
  END IF;

  RAISE NOTICE 'OK  cas 1 : project_id nullable, org_id obligatoire, client_id en SET NULL, policies fermees a anon';
END $$;

-- ── Decor commun aux cas 2 a 5 ──────────────────────────────────────────────
-- Une facture hors projet dans l'organisation du seed, plus une seconde
-- organisation avec son propre admin pour le cas 4.
DO $$
DECLARE
  v_org     uuid := '11111111-1111-1111-1111-111111111111';
  v_admin   uuid := '22222222-2222-2222-2222-222222222221';
  v_prod    uuid := '22222222-2222-2222-2222-222222222222';
  v_autre_o uuid := '11111111-1111-1111-1111-1111111111ff';
  v_autre_a uuid := '222222ff-2222-2222-2222-2222222222ff';
  v_facture uuid;
  v_ligne   uuid;
BEGIN
  IF (SELECT role FROM public.profiles WHERE id = v_admin) <> 'admin' THEN
    RAISE EXCEPTION 'Decor : le compte admin du seed n''a pas le role admin, les cas ne prouveraient rien.';
  END IF;
  IF (SELECT role FROM public.profiles WHERE id = v_prod) <> 'charge_prod' THEN
    RAISE EXCEPTION 'Decor : le compte charge_prod du seed n''a pas le role charge_prod.';
  END IF;

  -- Seconde organisation, et son admin. auth.users porte la cle etrangere
  -- de profiles, donc les deux lignes sont necessaires.
  INSERT INTO public.organisations (id, legal_name) VALUES (v_autre_o, 'Autre maison')
    ON CONFLICT (id) DO NOTHING;
  INSERT INTO auth.users (instance_id, id, aud, role, email, created_at, updated_at)
       VALUES ('00000000-0000-0000-0000-000000000000', v_autre_a, 'authenticated',
               'authenticated', 'admin@autre.example', now(), now())
    ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, org_id, full_name, email, role, actif)
       VALUES (v_autre_a, v_autre_o, 'Admin Autre', 'admin@autre.example', 'admin', true)
    ON CONFLICT (id) DO UPDATE SET org_id = EXCLUDED.org_id, role = EXCLUDED.role;

  -- La facture hors projet, avec une ligne pour le cas 5.
  INSERT INTO public.factures (org_id, project_id, type, montant_ht, objet)
       VALUES (v_org, NULL, 'globale', 450, 'Cadreur, journee du 12/12')
    RETURNING id INTO v_facture;
  INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
       VALUES (v_facture, 'Cadreur', 450) RETURNING id INTO v_ligne;

  PERFORM set_config('essai.facture', v_facture::text, true);
  PERFORM set_config('essai.ligne',   v_ligne::text,   true);
  PERFORM set_config('essai.org',     v_org::text,     true);
  PERFORM set_config('essai.autre_a', v_autre_a::text, true);
END $$;

-- ── Cas 2 : l'admin de l'organisation voit et ecrit ─────────────────────────
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222221","role":"authenticated"}',
  true);

DO $$
DECLARE
  v_facture uuid := current_setting('essai.facture')::uuid;
  n         integer;
  v_neuve   uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Cas 2 : le compte de test n''est pas vu comme admin, le cas ne prouve rien.';
  END IF;

  SELECT count(*) INTO n FROM public.factures WHERE id = v_facture;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 2 : l''admin devrait voir sa facture hors projet, il en voit %.', n;
  END IF;

  INSERT INTO public.factures (org_id, project_id, type, montant_ht)
       VALUES (current_setting('essai.org')::uuid, NULL, 'globale', 120)
    RETURNING id INTO v_neuve;
  IF v_neuve IS NULL THEN
    RAISE EXCEPTION 'Cas 2 : l''admin n''a pas pu creer de facture hors projet.';
  END IF;

  UPDATE public.factures SET montant_ht = 500 WHERE id = v_facture;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 2 : l''admin n''a pas pu modifier sa facture hors projet (% ligne).', n;
  END IF;

  DELETE FROM public.factures WHERE id = v_neuve;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 2 : l''admin n''a pas pu supprimer la facture qu''il vient de creer (% ligne).', n;
  END IF;

  RAISE NOTICE 'OK  cas 2 : l''admin de l''organisation voit et ecrit une facture hors projet';
END $$;

-- ── Cas 5 : les lignes suivent la facture ───────────────────────────────────
-- facture_lignes_write delegue a factures. Si sa sous-requete etait restee
-- sur can_edit_outil(f.project_id), elle rendrait faux sur un project_id nul
-- et PERSONNE ne pourrait ecrire ces lignes, sans erreur lisible.
-- Joue encore sous l'admin, avant de changer de compte.
DO $$
DECLARE
  v_facture uuid := current_setting('essai.facture')::uuid;
  v_ligne   uuid := current_setting('essai.ligne')::uuid;
  n         integer;
BEGIN
  SELECT count(*) INTO n FROM public.facture_lignes WHERE id = v_ligne;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 5 : l''admin devrait voir la ligne de sa facture hors projet, il en voit %.', n;
  END IF;

  INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
       VALUES (v_facture, 'Defraiement', 50);

  UPDATE public.facture_lignes SET prix_ht = 460 WHERE id = v_ligne;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 5 : l''admin n''a pas pu modifier la ligne (% ligne).', n;
  END IF;

  DELETE FROM public.facture_lignes WHERE id = v_ligne;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 5 : l''admin n''a pas pu supprimer la ligne (% ligne).', n;
  END IF;

  RAISE NOTICE 'OK  cas 5 : les lignes d''une facture hors projet sont ecrivables par l''admin';
END $$;

-- ── Cas 3 : le charge de production ne la voit pas ──────────────────────────
-- Il a pourtant acces a la page Compta (ROLES_FINANCE). Une facture hors
-- projet n'est rattachee a aucune equipe : il ne doit ni la voir ni la creer.
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}',
  true);

DO $$
DECLARE
  v_facture uuid := current_setting('essai.facture')::uuid;
  n         integer;
BEGIN
  IF public.is_admin() THEN
    RAISE EXCEPTION 'Cas 3 : le charge de production est vu comme admin, le cas ne prouve rien.';
  END IF;
  IF public.get_user_org_id() <> current_setting('essai.org')::uuid THEN
    RAISE EXCEPTION 'Cas 3 : le charge de production n''est pas dans l''organisation de la facture, le cas ne prouve rien.';
  END IF;

  SELECT count(*) INTO n FROM public.factures WHERE id = v_facture;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 3 : le charge de production voit % facture(s) hors projet.', n;
  END IF;

  BEGIN
    INSERT INTO public.factures (org_id, project_id, type, montant_ht)
         VALUES (current_setting('essai.org')::uuid, NULL, 'globale', 999);
    RAISE EXCEPTION 'Cas 3 : le charge de production a pu CREER une facture hors projet.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- attendu
  END;

  UPDATE public.factures SET montant_ht = 1 WHERE id = v_facture;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 3 : le charge de production a pu MODIFIER % facture(s) hors projet.', n;
  END IF;

  RAISE NOTICE 'OK  cas 3 : le charge de production ne voit ni ne cree une facture hors projet';
END $$;

-- ── Cas 4 : l'admin d'une autre organisation ne la voit pas ─────────────────
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"222222ff-2222-2222-2222-2222222222ff","role":"authenticated"}',
  true);

DO $$
DECLARE
  v_facture uuid := current_setting('essai.facture')::uuid;
  n         integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Cas 4 : l''admin de l''autre organisation n''est pas vu comme admin, le cas ne prouve rien.';
  END IF;
  IF public.get_user_org_id() = current_setting('essai.org')::uuid THEN
    RAISE EXCEPTION 'Cas 4 : les deux admins sont dans la meme organisation, le cas ne prouve rien.';
  END IF;

  SELECT count(*) INTO n FROM public.factures WHERE id = v_facture;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 4 : un admin d''une autre organisation voit % facture(s).', n;
  END IF;

  RAISE NOTICE 'OK  cas 4 : etre admin ailleurs ne donne acces a rien ici';
END $$;

ROLLBACK;
