-- Tests du figeage du budget d'un lot a l'acceptation d'un devis.
-- Idempotent : tout est annule a la fin.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_projet uuid;
  v_lot    uuid;
  v_v1     uuid;
  v_v2     uuid;
  v_fige   uuid;
  v_quand  timestamptz;
  v_quand2 timestamptz;
BEGIN
  SELECT id INTO v_projet FROM public.projects LIMIT 1;
  IF v_projet IS NULL THEN RAISE EXCEPTION 'Aucun projet dans le jeu de test.'; END IF;

  INSERT INTO public.devis_lots (project_id, title)
       VALUES (v_projet, 'Lot de test figeage') RETURNING id INTO v_lot;
  INSERT INTO public.devis (project_id, lot_id, version_number, title, status)
       VALUES (v_projet, v_lot, 1, 'V1', 'brouillon') RETURNING id INTO v_v1;
  INSERT INTO public.devis (project_id, lot_id, version_number, title, status)
       VALUES (v_projet, v_lot, 2, 'V2', 'brouillon') RETURNING id INTO v_v2;

  -- Cas 1 : la premiere acceptation fige le budget sur ce devis.
  UPDATE public.devis SET status = 'accepte' WHERE id = v_v1;
  SELECT budget_fige_devis_id, budget_fige_at INTO v_fige, v_quand
    FROM public.devis_lots WHERE id = v_lot;
  IF v_fige IS DISTINCT FROM v_v1 THEN
    RAISE EXCEPTION 'Cas 1 : le budget devrait etre fige sur la V1, il l''est sur %', v_fige;
  END IF;
  IF v_quand IS NULL THEN
    RAISE EXCEPTION 'Cas 1 : budget_fige_at est reste nul.';
  END IF;

  -- Cas 2 : accepter une version suivante ne deplace PAS le figeage. Le
  -- deplacement est une decision prise dans le Desk, pas un effet de bord.
  UPDATE public.devis SET status = 'accepte' WHERE id = v_v2;
  SELECT budget_fige_devis_id INTO v_fige FROM public.devis_lots WHERE id = v_lot;
  IF v_fige IS DISTINCT FROM v_v1 THEN
    RAISE EXCEPTION 'Cas 2 : la V2 a deplace le figeage vers %', v_fige;
  END IF;

  -- Cas 3 : un devis accepte puis refuse ne libere pas le budget.
  UPDATE public.devis SET status = 'refuse' WHERE id = v_v1;
  SELECT budget_fige_devis_id INTO v_fige FROM public.devis_lots WHERE id = v_lot;
  IF v_fige IS DISTINCT FROM v_v1 THEN
    RAISE EXCEPTION 'Cas 3 : le refus a libere le figeage, devenu %', v_fige;
  END IF;

  -- Cas 4 : une seconde acceptation du meme devis ne rejoue rien. Le webhook
  -- de signature peut tres bien arriver deux fois.
  SELECT budget_fige_at INTO v_quand FROM public.devis_lots WHERE id = v_lot;
  UPDATE public.devis SET status = 'accepte' WHERE id = v_v2;
  SELECT budget_fige_at INTO v_quand2 FROM public.devis_lots WHERE id = v_lot;
  IF v_quand2 IS DISTINCT FROM v_quand THEN
    RAISE EXCEPTION 'Cas 4 : une re-acceptation a touche le figeage.';
  END IF;
END $$;

ROLLBACK;
\echo 'figeage_budget : les quatre cas passent.'
