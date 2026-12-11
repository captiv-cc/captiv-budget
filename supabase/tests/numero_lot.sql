-- Tests de prochain_numero_lot. Idempotent : tout est annule a la fin.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_org uuid;
  v_a   text;
  v_b   text;
  v_per text := to_char(now() AT TIME ZONE 'Europe/Paris', 'YYYYMM');
BEGIN
  SELECT id INTO v_org FROM public.organisations LIMIT 1;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Aucune organisation dans le jeu de test.'; END IF;

  -- Vigilance 1 : deux appels de suite ne rendent jamais le meme numero.
  v_a := public.prochain_numero_lot(v_org);
  v_b := public.prochain_numero_lot(v_org);
  IF v_a = v_b THEN
    RAISE EXCEPTION 'Deux appels ont rendu le meme numero : %', v_a;
  END IF;

  -- Format : DE + AAAAMM + tiret + trois chiffres.
  IF v_a !~ '^DE[0-9]{6}-[0-9]{3}$' THEN
    RAISE EXCEPTION 'Format inattendu : %', v_a;
  END IF;

  -- La periode courante est bien celle du numero.
  IF left(right(v_a, 10), 6) <> v_per THEN
    RAISE EXCEPTION 'Periode inattendue dans % (attendu %)', v_a, v_per;
  END IF;
END $$;

ROLLBACK;
BEGIN;

DO $$
DECLARE
  v_org    uuid;
  v_n      text;
  v_avant  integer;
  v_per    text := to_char(now() AT TIME ZONE 'Europe/Paris', 'YYYYMM');
  v_attendu text;
BEGIN
  SELECT id INTO v_org FROM public.organisations LIMIT 1;

  -- Vigilance 3 : un compteur d'une periode passee ne deborde pas sur la
  -- periode courante. On en pose un tres haut sur decembre 2025, et on
  -- verifie que le numero rendu suit le compteur de la periode COURANTE,
  -- pas celui de 2025.
  SELECT COALESCE(dernier, 0) INTO v_avant
    FROM public.devis_lots_sequence WHERE org_id = v_org AND periode = v_per;
  v_avant := COALESCE(v_avant, 0);

  INSERT INTO public.devis_lots_sequence (org_id, periode, dernier)
  VALUES (v_org, '202512', 57)
  ON CONFLICT (org_id, periode) DO UPDATE SET dernier = 57;

  v_n := public.prochain_numero_lot(v_org);
  v_attendu := 'DE' || v_per || '-' || lpad((v_avant + 1)::text, 3, '0');
  IF v_n <> v_attendu THEN
    RAISE EXCEPTION 'La periode passee a deborde : % (attendu %)', v_n, v_attendu;
  END IF;
END $$;

ROLLBACK;
BEGIN;

DO $$
DECLARE
  v_projet uuid;
  v_id     uuid;
  v_num    text;
BEGIN
  SELECT id INTO v_projet FROM public.projects LIMIT 1;
  IF v_projet IS NULL THEN RAISE EXCEPTION 'Aucun projet dans le jeu de test.'; END IF;

  -- Un lot cree sans numero en recoit un tout seul. Le trigger est le seul
  -- endroit ou tous les chemins de creation se rejoignent.
  INSERT INTO public.devis_lots (project_id, title)
  VALUES (v_projet, 'Lot de test numerotation')
  RETURNING id, numero INTO v_id, v_num;

  IF v_num IS NULL THEN
    RAISE EXCEPTION 'Le lot cree n''a recu aucun numero.';
  END IF;
  IF v_num !~ '^DE[0-9]{6}-[0-9]{3}$' THEN
    RAISE EXCEPTION 'Numero pose au mauvais format : %', v_num;
  END IF;

  -- Un numero fourni explicitement n'est pas ecrase.
  INSERT INTO public.devis_lots (project_id, title, numero)
  VALUES (v_projet, 'Lot au numero impose', 'DE209901-042')
  RETURNING numero INTO v_num;
  IF v_num <> 'DE209901-042' THEN
    RAISE EXCEPTION 'Le numero impose a ete ecrase par %', v_num;
  END IF;
END $$;

ROLLBACK;
BEGIN;

DO $$
DECLARE
  v_projet2 uuid;
  v_num1    text;
  v_num2    text;
  v_per     text := to_char(now() AT TIME ZONE 'Europe/Paris', 'YYYYMM');
BEGIN
  -- La sequence est comptee par organisation : deux organisations qui creent
  -- leur premier lot le meme mois visent toutes les deux le -001. Si
  -- l'unicite du numero est posee globalement, la seconde ne peut plus creer
  -- un seul lot, et la numerotation retroactive de la migration echoue au
  -- push des que la base porte deux organisations.
  INSERT INTO public.organisations (id, legal_name)
  VALUES ('99999999-9999-9999-9999-999999999999', 'ORG DE TEST NUMERO');
  INSERT INTO public.projects (id, org_id, title)
  VALUES ('88888888-8888-8888-8888-888888888888',
          '99999999-9999-9999-9999-999999999999', 'Projet org deux')
  RETURNING id INTO v_projet2;

  INSERT INTO public.devis_lots (project_id, title)
  VALUES (v_projet2, 'Premier lot de la seconde organisation')
  RETURNING numero INTO v_num2;

  IF v_num2 <> 'DE' || v_per || '-001' THEN
    RAISE EXCEPTION 'La seconde organisation devrait repartir a 001, elle a eu %', v_num2;
  END IF;

  -- Et la premiere organisation continue sa propre suite sans etre genee.
  INSERT INTO public.devis_lots (project_id, title)
  VALUES ((SELECT id FROM public.projects
            WHERE org_id <> '99999999-9999-9999-9999-999999999999' LIMIT 1),
          'Lot suivant de la premiere organisation')
  RETURNING numero INTO v_num1;

  IF v_num1 = v_num2 THEN
    RAISE EXCEPTION 'Les deux organisations ont recu le meme numero : %', v_num1;
  END IF;
END $$;

ROLLBACK;
\echo 'numero_lot : tous les cas passent.'
