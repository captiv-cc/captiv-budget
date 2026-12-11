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

  INSERT INTO public.factures (project_id, type, montant_ht)
       VALUES (v_projet, 'globale', 1000) RETURNING id INTO v_facture;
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
  INSERT INTO public.factures (project_id, type, montant_ht)
       VALUES (v_projet, 'globale', 0) RETURNING id INTO v_facture;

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
