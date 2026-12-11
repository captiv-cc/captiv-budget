-- Tests d'etancheite de public.facture_lignes.
--
-- La RLS de cette table ne refait pas le controle de factures : elle le
-- delegue, par une sous-requete sur factures elle-meme filtree. Ce fichier
-- verifie donc deux choses de nature differente : la forme des policies
-- (role et commande), que seul le catalogue peut dire, et le comportement de
-- la cascade et des contraintes, que le DML montre.
--
-- Joue en superuser, donc la RLS ne s'applique pas aux cas 3 et 4 : c'est
-- voulu, ils testent les contraintes, pas les droits.
--
-- Idempotent : tout est annule a la fin.
\set ON_ERROR_STOP on
BEGIN;

-- ── Cas 1 : la RLS est active ───────────────────────────────────────────────
DO $$
DECLARE v_on boolean;
BEGIN
  SELECT rowsecurity INTO v_on
    FROM pg_tables WHERE schemaname = 'public' AND tablename = 'facture_lignes';
  IF v_on IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : la table public.facture_lignes n''existe pas.';
  END IF;
  IF NOT v_on THEN
    RAISE EXCEPTION 'Cas 1 : la RLS n''est pas activee sur facture_lignes.';
  END IF;
  RAISE NOTICE 'OK  cas 1 : la RLS est active sur facture_lignes';
END $$;

-- ── Cas 2 : deux policies, reservees a authenticated ────────────────────────
-- anon est exclu au niveau du role, et pas seulement par la sous-requete :
-- une policy laissee a PUBLIC ne serait refusee que par la RLS de factures,
-- donc par une seule serrure au lieu de deux.
DO $$
DECLARE
  n       integer;
  cmds    text;
  mauvais text;
BEGIN
  SELECT count(*), string_agg(polcmd::text, ',' ORDER BY polcmd::text)
    INTO n, cmds
    FROM pg_policy WHERE polrelid = 'public.facture_lignes'::regclass;

  IF n <> 2 THEN
    RAISE EXCEPTION 'Cas 2 : % policies sur facture_lignes au lieu de 2.', n;
  END IF;
  IF cmds <> '*,r' THEN
    RAISE EXCEPTION 'Cas 2 : commandes des policies = % au lieu de « *,r » (une ALL, une SELECT).', cmds;
  END IF;

  SELECT string_agg(polname, ', ' ORDER BY polname) INTO mauvais
    FROM pg_policy
   WHERE polrelid = 'public.facture_lignes'::regclass
     AND polroles <> ARRAY['authenticated'::regrole]::oid[];
  IF mauvais IS NOT NULL THEN
    RAISE EXCEPTION 'Cas 2 : ces policies ne sont pas reservees a authenticated : %', mauvais;
  END IF;
  RAISE NOTICE 'OK  cas 2 : deux policies (ALL + SELECT), reservees a authenticated';
END $$;

-- ── Cas 3 : supprimer une facture supprime ses lignes ───────────────────────
DO $$
DECLARE
  v_projet  uuid;
  v_facture uuid;
  n         integer;
BEGIN
  SELECT id INTO v_projet FROM public.projects LIMIT 1;
  IF v_projet IS NULL THEN RAISE EXCEPTION 'Aucun projet dans le jeu de test.'; END IF;

  INSERT INTO public.factures (org_id, project_id, type, montant_ht)
       VALUES ((SELECT org_id FROM public.projects WHERE id = v_projet), v_projet, 'globale', 1000) RETURNING id INTO v_facture;
  INSERT INTO public.facture_lignes (facture_id, titre, prix_ht, sort_order)
       VALUES (v_facture, 'Equipe', 600, 0), (v_facture, 'Materiel', 400, 1);

  SELECT count(*) INTO n FROM public.facture_lignes WHERE facture_id = v_facture;
  IF n <> 2 THEN RAISE EXCEPTION 'Cas 3 : % lignes inserees au lieu de 2.', n; END IF;

  DELETE FROM public.factures WHERE id = v_facture;
  SELECT count(*) INTO n FROM public.facture_lignes WHERE facture_id = v_facture;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 3 : % lignes ont survecu a la suppression de leur facture.', n;
  END IF;
  RAISE NOTICE 'OK  cas 3 : la suppression d''une facture emporte ses lignes';
END $$;

-- ── Cas 4 : prix_ht de signe libre, titre obligatoire ───────────────────────
-- La ligne « Global » porte la remise globale : elle peut etre negative.
DO $$
DECLARE
  v_projet  uuid;
  v_facture uuid;
  v_prix    numeric;
BEGIN
  SELECT id INTO v_projet FROM public.projects LIMIT 1;
  INSERT INTO public.factures (org_id, project_id, type, montant_ht)
       VALUES ((SELECT org_id FROM public.projects WHERE id = v_projet), v_projet, 'globale', 0) RETURNING id INTO v_facture;

  INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
       VALUES (v_facture, 'Global', -1598.00);
  SELECT prix_ht INTO v_prix FROM public.facture_lignes WHERE facture_id = v_facture;
  IF v_prix <> -1598.00 THEN
    RAISE EXCEPTION 'Cas 4 : prix_ht negatif mal enregistre (%).', v_prix;
  END IF;

  BEGIN
    INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
         VALUES (v_facture, NULL, 10);
    RAISE EXCEPTION 'Cas 4 : un titre nul a ete accepte.';
  EXCEPTION WHEN not_null_violation THEN
    NULL; -- attendu
  END;

  RAISE NOTICE 'OK  cas 4 : prix_ht de signe libre, titre obligatoire';
END $$;

ROLLBACK;

-- ── Cas 5 : lire le budget ne donne pas le droit d'ecrire les lignes ────────
-- Le controle de forme du cas 2 ne regarde que le role et la commande. Il
-- passerait meme si la policy d'ecriture ne verifiait qu'un droit de lecture,
-- ce qui est precisement le piege : une sous-requete `EXISTS (SELECT 1 FROM
-- factures ...)` est une LECTURE, et les policies permissives de factures se
-- combinent en OR, donc can_read_outil suffirait a ouvrir l'ecriture.
--
-- Le role est pose au niveau de la transaction : un SET ROLE suivi d'un RESET
-- a l'interieur d'un DO fait tomber le backend.
BEGIN;

DO $$
DECLARE
  v_projet  uuid;
  v_facture uuid;
  v_ligne   uuid;
  v_presta  uuid := '22222222-2222-2222-2222-222222222223';
BEGIN
  SELECT p.id INTO v_projet
    FROM public.projects p
    JOIN public.profiles pr ON pr.id = v_presta AND pr.org_id = p.org_id
   LIMIT 1;
  IF v_projet IS NULL THEN
    RAISE EXCEPTION 'Cas 5 : aucun projet dans l''organisation du prestataire de test.';
  END IF;

  -- La cle 'budget' doit exister : project_access_permissions.outil_key
  -- reference outils_catalogue, que le baseline local ne garnit pas.
  INSERT INTO public.outils_catalogue (key, label)
       VALUES ('budget', 'Budget') ON CONFLICT (key) DO NOTHING;

  -- Prestataire membre du projet, avec le budget en LECTURE SEULE.
  INSERT INTO public.project_access (user_id, project_id)
       VALUES (v_presta, v_projet) ON CONFLICT DO NOTHING;
  INSERT INTO public.project_access_permissions
              (user_id, project_id, outil_key, can_read, can_comment, can_edit)
       VALUES (v_presta, v_projet, 'budget', true, false, false)
  ON CONFLICT (user_id, project_id, outil_key)
  DO UPDATE SET can_read = true, can_edit = false;

  INSERT INTO public.factures (org_id, project_id, type, montant_ht)
       VALUES ((SELECT org_id FROM public.projects WHERE id = v_projet), v_projet, 'globale', 1000) RETURNING id INTO v_facture;
  INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
       VALUES (v_facture, 'Equipe', 1000) RETURNING id INTO v_ligne;

  -- Les ids passent par des reglages de transaction et non par une table
  -- temporaire : apres le SET LOCAL ROLE, le role authenticated n'a aucun
  -- droit sur une table creee par le superutilisateur.
  PERFORM set_config('essai.facture', v_facture::text, true);
  PERFORM set_config('essai.ligne',   v_ligne::text,   true);
  PERFORM set_config('essai.projet',  v_projet::text,  true);
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222223","role":"authenticated"}',
  true);

DO $$
DECLARE
  v_facture uuid;
  v_ligne   uuid;
  v_projet  uuid;
  n         integer;
BEGIN
  v_facture := current_setting('essai.facture')::uuid;
  v_ligne   := current_setting('essai.ligne')::uuid;
  v_projet  := current_setting('essai.projet')::uuid;

  -- Le decor : il lit le budget, il ne l'ecrit pas.
  IF NOT public.can_read_outil(v_projet, 'budget') THEN
    RAISE EXCEPTION 'Cas 5 : le prestataire de test ne lit pas le budget, le cas ne prouve rien.';
  END IF;
  IF public.can_edit_outil(v_projet, 'budget') THEN
    RAISE EXCEPTION 'Cas 5 : le prestataire de test peut editer le budget, le cas ne prouve rien.';
  END IF;

  SELECT count(*) INTO n FROM public.facture_lignes WHERE id = v_ligne;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 5 : il devrait voir la ligne (lecture du budget), il en voit %.', n;
  END IF;

  -- Ecrire doit lui etre refuse, des trois facons.
  BEGIN
    INSERT INTO public.facture_lignes (facture_id, titre, prix_ht)
         VALUES (v_facture, 'Ligne glissee', 99999);
    RAISE EXCEPTION 'Cas 5 : un lecteur du budget a pu INSERER une ligne de facture.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- attendu
  END;

  UPDATE public.facture_lignes SET prix_ht = 1 WHERE id = v_ligne;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 5 : un lecteur du budget a pu MODIFIER % ligne(s) de facture.', n;
  END IF;

  DELETE FROM public.facture_lignes WHERE id = v_ligne;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 5 : un lecteur du budget a pu SUPPRIMER % ligne(s) de facture.', n;
  END IF;

  RAISE NOTICE 'OK  cas 5 : lire le budget ne donne pas le droit d''ecrire les lignes';
END $$;

ROLLBACK;
