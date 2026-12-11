-- Le bon de commande : une colonne sur factures, et le droit d'y toucher sur
-- un projet qui suit desormais l'ecriture sur les infos du projet.
--
-- Decision de Hugo du 11/12/2026 : bon_commande sort du trigger qui verrouille
-- les colonnes administratives. Les SEPT autres y restent, org_id et client_id
-- en tete : ce sont des frontieres entre organisations, pas des references de
-- dossier.

-- ── Cas 1 : factures.bon_commande existe, texte, nullable ──────────────────
BEGIN;
DO $$
DECLARE
  v_nullable text;
  v_type     text;
BEGIN
  SELECT is_nullable, data_type INTO v_nullable, v_type
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'factures'
     AND column_name = 'bon_commande';
  IF v_nullable IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : factures.bon_commande n''existe pas.';
  END IF;
  IF v_type <> 'text' THEN
    RAISE EXCEPTION 'Cas 1 : factures.bon_commande est % et non text.', v_type;
  END IF;
  IF v_nullable <> 'YES' THEN
    RAISE EXCEPTION 'Cas 1 : factures.bon_commande devrait etre nullable.';
  END IF;
  RAISE NOTICE 'OK  cas 1 : factures.bon_commande existe, texte, nullable';
END $$;
COMMIT;

-- ── Cas 2 : la reprise ne touche que les planifiees ──────────────────────
-- Une facture deja emise peut porter un autre BC, et l'ecraser reecrirait un
-- document parti chez un client.
--
-- Deux verifications, parce qu'une seule ne suffit pas. `supabase db reset`
-- applique les migrations AVANT le seed : la reprise tourne donc sur une
-- table vide en local, et son effet ne s'observe pas. On lit d'abord le SQL
-- reellement applique, que l'historique conserve, puis on eprouve la regle
-- sur des lignes fraiches.
BEGIN;
DO $$
DECLARE
  v_sql    text;
  v_projet uuid := '33333333-3333-3333-3333-333333333333';
  v_bc     text;
  v_plan   uuid;
  v_emise  uuid;
  v_apres  text;
BEGIN
  SELECT array_to_string(statements, E'\n') INTO v_sql
    FROM supabase_migrations.schema_migrations
   WHERE version = '20261212200000';
  IF v_sql IS NULL THEN
    RAISE EXCEPTION 'Cas 2 : la migration 20261212200000 n''est pas dans l''historique.';
  END IF;
  IF v_sql NOT LIKE '%UPDATE public.factures%' THEN
    RAISE EXCEPTION 'Cas 2 : la migration ne reprend aucun bon de commande.';
  END IF;
  IF v_sql NOT LIKE '%statut = ''planifiee''%' THEN
    RAISE EXCEPTION 'Cas 2 : la reprise de la migration ne se limite pas aux planifiees.';
  END IF;

  -- La regle, eprouvee sur des lignes fraiches.
  SELECT bon_commande INTO v_bc FROM public.projects WHERE id = v_projet;
  IF v_bc IS NULL THEN
    RAISE EXCEPTION 'Cas 2 : le projet de test n''a pas de bon de commande, le cas ne prouve rien.';
  END IF;

  INSERT INTO public.factures (org_id, project_id, type, montant_ht, statut)
       VALUES ((SELECT org_id FROM public.projects WHERE id = v_projet),
               v_projet, 'acompte', 1000, 'planifiee')
    RETURNING id INTO v_plan;
  INSERT INTO public.factures (org_id, project_id, type, montant_ht, statut)
       VALUES ((SELECT org_id FROM public.projects WHERE id = v_projet),
               v_projet, 'acompte', 1000, 'emise')
    RETURNING id INTO v_emise;

  UPDATE public.factures f
     SET bon_commande = p.bon_commande
    FROM public.projects p
   WHERE f.project_id = p.id
     AND f.statut = 'planifiee'
     AND f.bon_commande IS NULL
     AND p.bon_commande IS NOT NULL;

  SELECT bon_commande INTO v_apres FROM public.factures WHERE id = v_plan;
  IF v_apres IS DISTINCT FROM v_bc THEN
    RAISE EXCEPTION 'Cas 2 : la planifiee porte % au lieu du BC du projet, %.', v_apres, v_bc;
  END IF;
  SELECT bon_commande INTO v_apres FROM public.factures WHERE id = v_emise;
  IF v_apres IS NOT NULL THEN
    RAISE EXCEPTION 'Cas 2 : la reprise a ecrit % sur une facture deja emise.', v_apres;
  END IF;

  RAISE NOTICE 'OK  cas 2 : la reprise se limite aux planifiees, dans la migration et dans les faits';
END $$;
ROLLBACK;

-- ── Cas 3 et 4 : le trigger, vu par un compte qui edite les infos projet ──
-- Le role est pose au niveau de la transaction : un SET ROLE suivi d'un RESET
-- a l'interieur d'un DO fait tomber le backend. Et dans un DO appartenant au
-- superutilisateur, le trigger ne se comporterait pas comme pour un
-- utilisateur : le cas passerait a tort.
BEGIN;

DO $$
DECLARE
  v_projet uuid := '33333333-3333-3333-3333-333333333333';
  v_presta uuid := '22222222-2222-2222-2222-222222222223';
BEGIN
  INSERT INTO public.outils_catalogue (key, label)
       VALUES ('projet_info', 'Infos projet') ON CONFLICT (key) DO NOTHING;
  INSERT INTO public.project_access (user_id, project_id)
       VALUES (v_presta, v_projet) ON CONFLICT DO NOTHING;
  INSERT INTO public.project_access_permissions
              (user_id, project_id, outil_key, can_read, can_comment, can_edit)
       VALUES (v_presta, v_projet, 'projet_info', true, false, true)
  ON CONFLICT (user_id, project_id, outil_key)
  DO UPDATE SET can_read = true, can_edit = true;

  -- L'etat de depart, pour comparer apres.
  PERFORM set_config('essai.projet', v_projet::text, true);
  PERFORM set_config('essai.status',
    (SELECT status FROM public.projects WHERE id = v_projet), true);
  PERFORM set_config('essai.ref',
    coalesce((SELECT ref_projet FROM public.projects WHERE id = v_projet), ''), true);
  PERFORM set_config('essai.org',
    (SELECT org_id::text FROM public.projects WHERE id = v_projet), true);
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222223","role":"authenticated"}',
  true);

DO $$
DECLARE
  v_projet uuid := current_setting('essai.projet')::uuid;
  v_apres  text;
  n        integer;
BEGIN
  -- Le decor : il edite bien les infos du projet.
  IF NOT public.can_edit_outil(v_projet, 'projet_info') THEN
    RAISE EXCEPTION 'Cas 3 : le compte de test n''edite pas les infos projet, le cas ne prouve rien.';
  END IF;

  -- Cas 3 : le bon de commande passe.
  UPDATE public.projects SET bon_commande = 'BC-ESSAI-42' WHERE id = v_projet;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 3 : la policy a refuse l''update, % ligne(s) touchee(s).', n;
  END IF;
  SELECT bon_commande INTO v_apres FROM public.projects WHERE id = v_projet;
  IF v_apres <> 'BC-ESSAI-42' THEN
    RAISE EXCEPTION 'Cas 3 : le trigger a remis %, le bon de commande reste verrouille.', v_apres;
  END IF;
  RAISE NOTICE 'OK  cas 3 : qui edite les infos projet ecrit le bon de commande';

  -- Cas 4 : les sept autres colonnes administratives ne bougent pas.
  UPDATE public.projects
     SET status      = 'archive',
         ref_projet  = 'PIRATE-001',
         date_devis  = current_date,
         note_prod   = 'injectee',
         archived_at = now(),
         client_id   = NULL,
         org_id      = '99999999-9999-9999-9999-999999999999'
   WHERE id = v_projet;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- Sans ce garde, le cas passerait a vide : une policy qui refuse l'update
  -- ne change rien, donc les sept colonnes seraient « intactes » sans que le
  -- trigger ait rien fait, et le cas ne prouverait rien.
  IF n <> 1 THEN
    RAISE EXCEPTION 'Cas 4 : la policy a refuse l''update, % ligne(s) : le trigger n''a pas ete eprouve.', n;
  END IF;

  SELECT status INTO v_apres FROM public.projects WHERE id = v_projet;
  IF v_apres <> current_setting('essai.status') THEN
    RAISE EXCEPTION 'Cas 4 : status est passe a %.', v_apres;
  END IF;
  SELECT coalesce(ref_projet, '') INTO v_apres FROM public.projects WHERE id = v_projet;
  IF v_apres <> current_setting('essai.ref') THEN
    RAISE EXCEPTION 'Cas 4 : ref_projet est passe a %.', v_apres;
  END IF;
  SELECT org_id::text INTO v_apres FROM public.projects WHERE id = v_projet;
  IF v_apres <> current_setting('essai.org') THEN
    RAISE EXCEPTION 'Cas 4 : org_id est passe a %, la frontiere entre organisations a cede.', v_apres;
  END IF;
  SELECT count(*) INTO n FROM public.projects
   WHERE id = v_projet AND (archived_at IS NOT NULL OR note_prod = 'injectee'
                            OR date_devis IS NOT NULL OR client_id IS NULL);
  IF n <> 0 THEN
    RAISE EXCEPTION 'Cas 4 : une des colonnes archived_at, note_prod, date_devis, client_id a cede.';
  END IF;
  RAISE NOTICE 'OK  cas 4 : les sept autres colonnes administratives restent verrouillees';
END $$;

RESET ROLE;
ROLLBACK;

-- ── Cas 5 : la regle est ecrite dans la fonction, pas seulement appliquee ──
-- Sans ca, le prochain lecteur applique l'ancienne regle.
BEGIN;
DO $$
DECLARE
  v_src text;
  v_com text;
BEGIN
  SELECT prosrc INTO v_src FROM pg_proc WHERE proname = 'projects_guard_admin_cols';
  IF v_src IS NULL THEN
    RAISE EXCEPTION 'Cas 5 : projects_guard_admin_cols n''existe pas.';
  END IF;
  IF v_src LIKE '%NEW.bon_commande := OLD.bon_commande%' THEN
    RAISE EXCEPTION 'Cas 5 : la fonction remet encore bon_commande.';
  END IF;
  IF v_src NOT LIKE '%projet_info%' THEN
    RAISE EXCEPTION 'Cas 5 : la fonction ne dit pas que bon_commande suit projet_info.';
  END IF;

  -- Le commentaire CATALOGUE, pas celui du corps. CREATE OR REPLACE conserve
  -- le premier : une migration qui ne reecrit que le second laisse la base
  -- annoncer l'ancienne regle a qui l'interroge. Et chercher « projet_info »
  -- dans prosrc ne prouve rien : l'appel can_edit_outil(NEW.id, 'projet_info')
  -- met cette chaine dans le corps de toute facon.
  SELECT obj_description('public.projects_guard_admin_cols'::regproc, 'pg_proc')
    INTO v_com;
  IF v_com IS NULL THEN
    RAISE EXCEPTION 'Cas 5 : la fonction n''a aucun commentaire catalogue.';
  END IF;
  IF v_com NOT LIKE '%bon_commande%' THEN
    RAISE EXCEPTION
      'Cas 5 : le commentaire catalogue ne dit pas le sort de bon_commande. Il dit : %', v_com;
  END IF;

  RAISE NOTICE 'OK  cas 5 : la fonction et son commentaire portent la nouvelle regle';
END $$;
COMMIT;
