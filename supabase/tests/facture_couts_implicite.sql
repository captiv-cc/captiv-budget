-- ════════════════════════════════════════════════════════════════════════════
-- v_facture_couts : la vue résout le rattachement implicite comme le JS
-- ════════════════════════════════════════════════════════════════════════════
--
-- La règle, écrite une fois en JavaScript (`rattachementFacture.js`) et une
-- fois ici, parce que les deux écrans ne lisent pas la même chose : le budget
-- réel calcule dans le navigateur, la page Factures lit un agrégat serveur.
-- Deux implémentations qui divergent donneraient deux totaux sans dire lequel
-- croire, donc ce fichier existe pour qu'elles ne divergent pas en silence.
--
--   facturesRattachables(factures, lotId)
--     = les factures du projet dont le lot est celui-ci, annulées exclues
--   rattachementDeLaLigne(saisie, cibles)
--     = le facture_id écrit s'il existe ;
--       sinon, et seulement si cibles.length === 1, cette facture-là ;
--       sinon, rien.
--
-- Un lot sans lot (lot_id NULL) est un lot comme un autre : ses cibles sont
-- les factures du projet sans lot.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. Un lot à facture unique : ses coûts non rattachés comptent dessus ───
DO $$
DECLARE
  lot_unique uuid;
  facture_unique uuid;
  attendu numeric;
  obtenu numeric;
BEGIN
  SELECT f.lot_id, (array_agg(f.id))[1] INTO lot_unique, facture_unique
    FROM public.factures f
   WHERE f.statut <> 'annulee' AND f.project_id IS NOT NULL AND f.lot_id IS NOT NULL
   GROUP BY f.lot_id
  HAVING count(*) = 1
   LIMIT 1;

  IF lot_unique IS NULL THEN
    RAISE EXCEPTION 'le seed n a aucun lot a facture unique : le cas implicite n est pas exerce';
  END IF;

  SELECT coalesce(sum(br.montant_ht), 0) INTO attendu
    FROM public.budget_reel br
    LEFT JOIN public.devis_lines dl ON dl.id = br.devis_line_id
   WHERE br.lot_id = lot_unique
     AND br.montant_ht IS NOT NULL
     AND br.facture_id IS NULL
     AND coalesce(dl.regime, br.regime) IS DISTINCT FROM 'Interne';

  -- Le cas s'EXERCE, il ne se cherche pas. Le seed garnit le lot principal,
  -- qui porte trois factures ; le lot à facture unique, lui, peut très bien
  -- n'avoir aucun coût, et le test passait alors sans rien vérifier avant
  -- d'échouer sur un reset propre. On pose donc la ligne manquante dans la
  -- transaction, que le ROLLBACK final efface.
  IF attendu = 0 THEN
    INSERT INTO public.budget_reel (project_id, lot_id, description, montant_ht, regime, is_additif)
    VALUES (
      (SELECT f.project_id FROM public.factures f WHERE f.id = facture_unique),
      lot_unique, 'cout de test, implicite', 1234.00, 'Prestataire', true
    );
    attendu := 1234.00;
  END IF;

  SELECT coalesce(v.couts_externes, 0) INTO obtenu
    FROM public.v_facture_couts v WHERE v.facture_id = facture_unique;

  IF obtenu IS DISTINCT FROM attendu THEN
    RAISE EXCEPTION 'la vue ignore le rattachement implicite : % attendu, % obtenu', attendu, obtenu;
  END IF;
  RAISE NOTICE 'OK  un lot a facture unique voit ses couts comptes sur elle (% EUR)', attendu;
END $$;

-- ── 2. Un lot à plusieurs factures : rien d'implicite ──────────────────────
-- Dès qu'il y a deux cibles, il n'y a plus de réponse évidente, donc la vue
-- ne doit rien deviner. C'est le cas qui casse si on écrit la règle « le lot
-- a une facture » au lieu de « le lot a UNE SEULE facture ».
DO $$
DECLARE lot_multi uuid; non_rattache numeric; compte numeric;
BEGIN
  SELECT f.lot_id INTO lot_multi
    FROM public.factures f
   WHERE f.statut <> 'annulee' AND f.lot_id IS NOT NULL
   GROUP BY f.lot_id HAVING count(*) > 1 LIMIT 1;

  IF lot_multi IS NULL THEN
    RAISE EXCEPTION 'le seed n a aucun lot a plusieurs factures';
  END IF;

  SELECT coalesce(sum(br.montant_ht), 0) INTO non_rattache
    FROM public.budget_reel br
   WHERE br.lot_id = lot_multi AND br.facture_id IS NULL AND br.montant_ht IS NOT NULL;

  SELECT coalesce(sum(v.couts_externes + v.couts_internes), 0) INTO compte
    FROM public.v_facture_couts v
    JOIN public.factures f ON f.id = v.facture_id
   WHERE f.lot_id = lot_multi;

  IF compte > (SELECT coalesce(sum(br.montant_ht), 0) FROM public.budget_reel br
                WHERE br.lot_id = lot_multi AND br.facture_id IS NOT NULL) THEN
    RAISE EXCEPTION 'la vue devine sur un lot a plusieurs factures : % compte pour % ecrits',
      compte, (SELECT coalesce(sum(br.montant_ht), 0) FROM public.budget_reel br
                WHERE br.lot_id = lot_multi AND br.facture_id IS NOT NULL);
  END IF;
  RAISE NOTICE 'OK  un lot a plusieurs factures ne devine rien (% EUR laisses de cote)', non_rattache;
END $$;

-- ── 3. Une facture annulée ne compte pas comme cible ───────────────────────
-- Un lot qui a une facture vivante et une annulée a UNE cible, donc
-- l'implicite joue. S'il en avait deux vivantes, l'annuler l'une doit le
-- rallumer. C'est le même test que `ignore une facture annulée dans le
-- compte de l'implicite` côté JS.
DO $$
DECLARE lot_multi uuid; facture_restante uuid; attendu numeric; obtenu numeric;
BEGIN
  SELECT f.lot_id INTO lot_multi
    FROM public.factures f
   WHERE f.statut <> 'annulee' AND f.lot_id IS NOT NULL
   GROUP BY f.lot_id HAVING count(*) > 1 LIMIT 1;

  -- On annule toutes les factures du lot sauf une, dans la transaction.
  SELECT (array_agg(f.id ORDER BY f.id))[1] INTO facture_restante
    FROM public.factures f WHERE f.lot_id = lot_multi AND f.statut <> 'annulee';
  UPDATE public.factures SET statut = 'annulee'
   WHERE lot_id = lot_multi AND id <> facture_restante;

  SELECT coalesce(sum(br.montant_ht), 0) INTO attendu
    FROM public.budget_reel br
    LEFT JOIN public.devis_lines dl ON dl.id = br.devis_line_id
   WHERE br.lot_id = lot_multi AND br.montant_ht IS NOT NULL
     AND br.facture_id IS NULL
     AND coalesce(dl.regime, br.regime) IS DISTINCT FROM 'Interne';

  SELECT coalesce(v.couts_externes, 0) INTO obtenu
    FROM public.v_facture_couts v WHERE v.facture_id = facture_restante;

  IF obtenu < attendu THEN
    RAISE EXCEPTION 'annuler les autres factures n a pas rallume l implicite : % attendu au moins, % obtenu',
      attendu, obtenu;
  END IF;
  RAISE NOTICE 'OK  une annulee ne compte pas comme cible, l implicite se rallume';
END $$;

-- ── 4. Le régime vient de la ligne de devis, pas de la copie ───────────────
-- budget_reel.regime n'est qu'un miroir nullable qu'aucun trigger ne tient
-- a jour, renseigne depuis le 11/12/2026 seulement. Le JS lit celui de la
-- ligne de devis. Effacer la copie ne doit donc rien changer.
DO $$
DECLARE avant numeric; apres numeric;
BEGIN
  SELECT coalesce(sum(couts_internes), 0) INTO avant FROM public.v_facture_couts;
  UPDATE public.budget_reel SET regime = NULL WHERE devis_line_id IS NOT NULL;
  SELECT coalesce(sum(couts_internes), 0) INTO apres FROM public.v_facture_couts;

  IF avant IS DISTINCT FROM apres THEN
    RAISE EXCEPTION 'la vue lit budget_reel.regime : % avant la copie effacee, % apres', avant, apres;
  END IF;
  IF avant = 0 THEN
    RAISE EXCEPTION 'le seed n a aucun cout interne rattache : le cas n est pas exerce';
  END IF;
  RAISE NOTICE 'OK  le regime vient de la ligne de devis (% EUR d interne, inchanges)', avant;
END $$;

ROLLBACK;
