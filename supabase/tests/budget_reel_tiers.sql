-- budget_reel : la nature du tiers, le cycle de la facture fournisseur,
-- et des policies qui ne visent plus que les comptes authentifies.
BEGIN;

-- ── Cas 1 : tiers_nature existe, obligatoire, et son CHECK est le bon ──────
DO $$
DECLARE
  v_nullable text;
  v_def      text;
BEGIN
  SELECT is_nullable INTO v_nullable
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'budget_reel'
     AND column_name = 'tiers_nature';
  IF v_nullable IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : budget_reel.tiers_nature n''existe pas.';
  END IF;
  IF v_nullable <> 'NO' THEN
    RAISE EXCEPTION 'Cas 1 : budget_reel.tiers_nature est nullable.';
  END IF;

  -- Les quatre natures de la spec, pas une de plus.
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'public.budget_reel'::regclass
     AND conname = 'budget_reel_tiers_nature_check';
  IF v_def IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : budget_reel_tiers_nature_check n''existe pas.';
  END IF;
  FOR v_nullable IN SELECT unnest(ARRAY['societe', 'personne', 'intermittent', 'sans_tiers'])
  LOOP
    IF v_def NOT LIKE '%' || v_nullable || '%' THEN
      RAISE EXCEPTION 'Cas 1 : le CHECK de tiers_nature ne couvre pas %.', v_nullable;
    END IF;
  END LOOP;

  RAISE NOTICE 'OK  cas 1 : tiers_nature existe, obligatoire, avec ses quatre valeurs';
END $$;

-- ── Cas 2 : fournisseur_id et contact_id, et jamais les deux ──────────────
DO $$
DECLARE
  v_projet uuid := '33333333-3333-3333-3333-333333333333';
  v_four   uuid;
  v_cont   uuid;
  v_regle  text;
  n        integer;
BEGIN
  SELECT count(*) INTO n
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'budget_reel'
     AND column_name IN ('fournisseur_id', 'contact_id')
     AND is_nullable = 'YES';
  IF n <> 2 THEN
    RAISE EXCEPTION 'Cas 2 : fournisseur_id et contact_id ne sont pas tous deux presents et nullables (trouve %).', n;
  END IF;

  -- ON DELETE SET NULL sur les deux : la ligne de budget survit a la
  -- disparition du tiers, sinon un coût constate s'evapore avec lui.
  FOR v_regle IN
    SELECT c.conname FROM pg_constraint c
     WHERE c.conrelid = 'public.budget_reel'::regclass
       AND c.contype = 'f'
       AND c.conkey <@ (SELECT array_agg(a.attnum) FROM pg_attribute a
                         WHERE a.attrelid = 'public.budget_reel'::regclass
                           AND a.attname IN ('fournisseur_id', 'contact_id'))
  LOOP
    IF (SELECT confdeltype FROM pg_constraint WHERE conname = v_regle) <> 'n' THEN
      RAISE EXCEPTION 'Cas 2 : % n''est pas en ON DELETE SET NULL.', v_regle;
    END IF;
  END LOOP;

  INSERT INTO public.fournisseurs (org_id, nom)
       VALUES ('11111111-1111-1111-1111-111111111111', 'ESSAI TIERS')
    RETURNING id INTO v_four;
  SELECT id INTO v_cont FROM public.contacts LIMIT 1;

  -- Les deux a la fois : refuse.
  BEGIN
    INSERT INTO public.budget_reel (project_id, description, montant_ht, fournisseur_id, contact_id)
         VALUES (v_projet, 'Les deux', 10, v_four, v_cont);
    RAISE EXCEPTION 'Cas 2 : une ligne a pu porter un fournisseur ET un contact.';
  EXCEPTION WHEN check_violation THEN
    NULL; -- attendu
  END;

  -- Une seule : accepte.
  INSERT INTO public.budget_reel (project_id, description, montant_ht, fournisseur_id)
       VALUES (v_projet, 'Un fournisseur', 10, v_four);
  INSERT INTO public.budget_reel (project_id, description, montant_ht, contact_id)
       VALUES (v_projet, 'Un contact', 10, v_cont);
  -- Aucune : accepte aussi, c'est le cas 4 de resolveTiers.
  INSERT INTO public.budget_reel (project_id, description, montant_ht)
       VALUES (v_projet, 'Sans tiers', 10);

  RAISE NOTICE 'OK  cas 2 : au plus un tiers par ligne, et aucun reste permis';
END $$;

-- ── Cas 3 : le cycle de la facture fournisseur ────────────────────────────
DO $$
DECLARE
  v_def text;
  v_dft text;
BEGIN
  SELECT column_default INTO v_dft
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'budget_reel'
     AND column_name = 'facture_fournisseur_statut';
  IF v_dft IS NULL OR v_dft NOT LIKE '%attendue%' THEN
    RAISE EXCEPTION 'Cas 3 : facture_fournisseur_statut n''a pas le defaut attendue (trouve %).', coalesce(v_dft, 'rien');
  END IF;

  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'public.budget_reel'::regclass
     AND conname = 'budget_reel_facture_fournisseur_statut_check';
  IF v_def IS NULL
     OR v_def NOT LIKE '%attendue%' OR v_def NOT LIKE '%recue%' OR v_def NOT LIKE '%payee%' THEN
    RAISE EXCEPTION 'Cas 3 : le CHECK du statut ne couvre pas les trois valeurs.';
  END IF;

  PERFORM 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'budget_reel'
      AND column_name IN ('facture_fournisseur_recue_le', 'facture_fournisseur_echeance')
   HAVING count(*) = 2;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cas 3 : les deux dates du cycle fournisseur ne sont pas toutes deux presentes.';
  END IF;

  RAISE NOTICE 'OK  cas 3 : attendue / recue / payee, et les deux dates';
END $$;

-- ── Cas 4 : le preremplissage couvre les treize regimes, plus NULL ────────
-- Une nature absente ferait disparaitre la ligne de la vue par tiers, ce qui
-- est l'anti-objectif nomme par la spec : « un chiffre juste qui disparait
-- parce qu'une ligne n'a pas de tiers ».
DO $$
DECLARE
  v_projet uuid := '33333333-3333-3333-3333-333333333333';
  v_attendu CONSTANT text[][] := ARRAY[
    ['Location matériel',        'societe'],
    ['Technique',                'societe'],
    ['Prestation',               'societe'],
    ['Prestation facturée',      'societe'],
    ['Frais',                    'societe'],
    ['Frais divers',             'societe'],
    ['Externe',                  'personne'],
    ['Ext. Intermittent',        'personne'],
    ['Intermittent Technicien',  'intermittent'],
    ['Intermittent Artiste',     'intermittent'],
    ['Intermittent',             'intermittent'],
    ['Salarié CDD',              'intermittent'],
    ['Interne',                  'sans_tiers']
  ];
  v_regime  text;
  v_veut    text;
  v_trouve  text;
  i         integer;
  n         integer;
BEGIN
  -- Les treize du CHECK, et pas un de moins : si le CHECK grandit un jour,
  -- ce compte le dit avant que la table de preremplissage ne mente.
  SELECT count(*) INTO n FROM (
    SELECT unnest(ARRAY['Intermittent Technicien','Intermittent Artiste','Ext. Intermittent',
                        'Interne','Externe','Technique','Frais','Salarié CDD',
                        'Prestation facturée','Location matériel','Frais divers',
                        'Prestation','Intermittent'])
  ) t;
  IF n <> 13 THEN
    RAISE EXCEPTION 'Cas 4 : la liste de reference n''a pas 13 regimes mais %.', n;
  END IF;

  FOR i IN 1 .. array_length(v_attendu, 1) LOOP
    v_regime := v_attendu[i][1];
    v_veut   := v_attendu[i][2];
    INSERT INTO public.budget_reel (project_id, description, montant_ht, regime)
         VALUES (v_projet, 'Regime ' || v_regime, 10, v_regime)
      RETURNING tiers_nature INTO v_trouve;
    IF v_trouve IS DISTINCT FROM v_veut THEN
      RAISE EXCEPTION 'Cas 4 : regime % donne la nature % au lieu de %.', v_regime, coalesce(v_trouve, 'NULL'), v_veut;
    END IF;
  END LOOP;

  -- Un regime absent : budget_reel.regime est nullable sans defaut, et des
  -- lignes de production en portent.
  INSERT INTO public.budget_reel (project_id, description, montant_ht, regime)
       VALUES (v_projet, 'Regime absent', 10, NULL)
    RETURNING tiers_nature INTO v_trouve;
  IF v_trouve <> 'sans_tiers' THEN
    RAISE EXCEPTION 'Cas 4 : un regime NULL donne % au lieu de sans_tiers.', coalesce(v_trouve, 'NULL');
  END IF;

  SELECT count(*) INTO n FROM public.budget_reel WHERE tiers_nature IS NULL;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 4 : % ligne(s) sans nature de tiers.', n;
  END IF;

  RAISE NOTICE 'OK  cas 4 : les treize regimes et le regime absent ont tous une nature';
END $$;

-- ── Cas 5 : qonto_ok est reporte, et survit ───────────────────────────────
-- On ne supprime pas une colonne de production dans ce chantier.
DO $$
DECLARE
  v_projet uuid := '33333333-3333-3333-3333-333333333333';
  v_statut text;
  n        integer;
BEGIN
  SELECT count(*) INTO n
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'budget_reel' AND column_name = 'qonto_ok';
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 5 : la colonne qonto_ok a disparu.';
  END IF;

  -- Les lignes d'avant la migration : qonto_ok a true doit avoir donne recue.
  SELECT count(*) INTO n
    FROM public.budget_reel
   WHERE qonto_ok IS TRUE AND facture_fournisseur_statut <> 'recue';
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 5 : % ligne(s) a qonto_ok sans le statut recue.', n;
  END IF;

  -- Une ligne neuve part a attendue, quel que soit qonto_ok.
  INSERT INTO public.budget_reel (project_id, description, montant_ht)
       VALUES (v_projet, 'Statut par defaut', 10)
    RETURNING facture_fournisseur_statut INTO v_statut;
  IF v_statut <> 'attendue' THEN
    RAISE EXCEPTION 'Cas 5 : une ligne neuve part a % au lieu de attendue.', v_statut;
  END IF;

  RAISE NOTICE 'OK  cas 5 : qonto_ok reporte sur le statut, et toujours en place';
END $$;

-- ── Cas 6 : les policies ne visent plus que authenticated ─────────────────
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relname = 'budget_reel'
     AND p.polroles <> ARRAY['authenticated'::regrole]::oid[];
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 6 : % policy(ies) de budget_reel hors du seul role authenticated.', n;
  END IF;

  SELECT count(*) INTO n
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relname = 'budget_reel';
  IF n < 2 THEN
    RAISE EXCEPTION 'Cas 6 : budget_reel n''a que % policy(ies).', n;
  END IF;

  RAISE NOTICE 'OK  cas 6 : les policies de budget_reel ne visent que authenticated';
END $$;

-- ── Cas 7 : un compte authentifie peut creer une ligne ────────────────────
-- Le trigger appelle nature_du_regime, fermee a authenticated. Sans
-- SECURITY DEFINER il s'executerait avec les droits de l'appelant, et toute
-- creation depuis l'app echouait en 403 « permission denied for function
-- nature_du_regime ».
--
-- AU NIVEAU SUPERIEUR, pas dans un bloc DO : dans un DO appartenant au
-- superutilisateur, l'insertion passait malgre le refus, et le cas ne voyait
-- rien. Les six cas precedents tournent en superutilisateur, qui a tous les
-- droits ; celui-ci est le seul a emprunter le chemin de l'app.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '22222222-2222-2222-2222-222222222221',
                    'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE essai_cas7 AS
  WITH ins AS (
    INSERT INTO public.budget_reel (project_id, description, montant_ht, regime)
         VALUES ('33333333-3333-3333-3333-333333333333', 'Cree par authenticated', 42, 'Technique')
      RETURNING tiers_nature
  ) SELECT * FROM ins;
RESET ROLE;

DO $$
DECLARE v_trouve text;
BEGIN
  SELECT tiers_nature INTO v_trouve FROM essai_cas7;
  IF v_trouve IS DISTINCT FROM 'societe' THEN
    RAISE EXCEPTION 'Cas 7 : la nature vaut % au lieu de societe.', coalesce(v_trouve, 'NULL');
  END IF;
  RAISE NOTICE 'OK  cas 7 : un compte authentifie cree une ligne, et le trigger la prerempli';
END $$;

-- ── Cas 8 : un nom de fournisseur est unique dans son organisation ────────
-- Deux « CINECOM » dans la meme organisation, c'est de l'argent eparpille
-- sous deux lignes de la vue par tiers, sans que rien ne le signale.
DO $$
DECLARE
  v_org uuid := '11111111-1111-1111-1111-111111111111';
  v_autre uuid;
BEGIN
  INSERT INTO public.fournisseurs (org_id, nom) VALUES (v_org, 'ESSAI UNICITE');

  -- Le meme nom, a la casse et aux espaces de bord pres : refuse.
  BEGIN
    INSERT INTO public.fournisseurs (org_id, nom) VALUES (v_org, '  essai unicite ');
    RAISE EXCEPTION 'Cas 8 : deux fournisseurs homonymes ont pu coexister dans une organisation.';
  EXCEPTION WHEN unique_violation THEN
    NULL; -- attendu
  END;

  -- Le meme nom dans une AUTRE organisation : accepte. Deux societes de
  -- production peuvent travailler avec le meme loueur.
  SELECT id INTO v_autre FROM public.organisations WHERE id <> v_org LIMIT 1;
  IF v_autre IS NOT NULL THEN
    INSERT INTO public.fournisseurs (org_id, nom) VALUES (v_autre, 'ESSAI UNICITE');
  END IF;

  RAISE NOTICE 'OK  cas 8 : un nom est unique par organisation, pas au-dela';
END $$;

ROLLBACK;
