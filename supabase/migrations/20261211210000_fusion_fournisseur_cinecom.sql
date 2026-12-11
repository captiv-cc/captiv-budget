-- Fusion des doublons CINECOM dans public.fournisseurs.
--
-- Contexte
-- La liste des fournisseurs porte deux lignes nommees CINECOM, l'une sans
-- type, l'autre de type Materiel. Les couts se repartissent donc entre deux
-- entites qui sont la meme societe, ce qui fausse le recap des paiements du
-- budget reel : un meme loueur y apparait deux fois, avec deux totaux.
-- Le doublon a pu exister parce qu'aucune contrainte d'unicite ne couvre
-- (org_id, nom). La contrainte n'est pas posee ici : il faut d'abord savoir
-- si d'autres doublons existent. Cette migration les signale sans y toucher.
--
-- Pieges traites
--  * matos_item_loueurs et matos_version_loueur_infos referencent fournisseurs
--    en ON DELETE CASCADE. Supprimer la doublure sans repointer detruirait des
--    lignes de materiel sans le moindre message.
--  * ces deux tables portent une contrainte unique qui inclut loueur_id, donc
--    un UPDATE direct peut la violer. On supprime la ligne perdante quand la
--    gagnante couvre deja le meme couple.
--  * devis_lines.fournisseur_id est en ON DELETE SET NULL : la perte y serait
--    silencieuse elle aussi.
--
-- La gagnante est celle qui porte le plus de references, puis la plus
-- ancienne. Les champs vides de la gagnante sont completes depuis la perdante
-- avant suppression, pour ne rien perdre.
--
-- Idempotente : relancee, elle ne trouve plus de doublon et ne fait rien.

DO $$
DECLARE
  v_org      uuid;
  v_garde    uuid;
  v_perdant  uuid;
  v_nb       int;
  v_lignes   int;
  v_fusions  int := 0;
  r          record;
BEGIN
  FOR v_org IN
    SELECT org_id
      FROM public.fournisseurs
     WHERE lower(btrim(nom)) = 'cinecom'
     GROUP BY org_id
    HAVING count(*) > 1
  LOOP
    SELECT count(*) INTO v_nb
      FROM public.fournisseurs
     WHERE org_id = v_org AND lower(btrim(nom)) = 'cinecom';

    IF v_nb > 5 THEN
      RAISE EXCEPTION
        'Fusion CINECOM : % lignes dans l''organisation %, trop pour une fusion automatique.',
        v_nb, v_org;
    END IF;

    SELECT f.id INTO v_garde
      FROM public.fournisseurs f
     WHERE f.org_id = v_org AND lower(btrim(f.nom)) = 'cinecom'
     ORDER BY (
         (SELECT count(*) FROM public.devis_lines              WHERE fournisseur_id = f.id)
       + (SELECT count(*) FROM public.matos_item_loueurs        WHERE loueur_id     = f.id)
       + (SELECT count(*) FROM public.matos_version_loueur_infos WHERE loueur_id    = f.id)
     ) DESC, f.created_at ASC NULLS LAST, f.id ASC
     LIMIT 1;

    FOR v_perdant IN
      SELECT id FROM public.fournisseurs
       WHERE org_id = v_org AND lower(btrim(nom)) = 'cinecom' AND id <> v_garde
       ORDER BY id
    LOOP
      -- Completer la gagnante avant de perdre la perdante.
      UPDATE public.fournisseurs g SET
        type            = COALESCE(g.type, p.type),
        siret           = COALESCE(g.siret, p.siret),
        email           = COALESCE(g.email, p.email),
        phone           = COALESCE(g.phone, p.phone),
        couleur         = COALESCE(g.couleur, p.couleur),
        actif           = COALESCE(g.actif, false) OR COALESCE(p.actif, false),
        is_loueur_matos = g.is_loueur_matos OR p.is_loueur_matos,
        notes           = CASE
                            WHEN g.notes IS NULL OR btrim(g.notes) = '' THEN p.notes
                            WHEN p.notes IS NULL OR btrim(p.notes) = '' THEN g.notes
                            ELSE g.notes || E'\n' || p.notes
                          END
        FROM public.fournisseurs p
       WHERE g.id = v_garde AND p.id = v_perdant;

      -- devis_lines : aucune contrainte unique, repointage direct.
      UPDATE public.devis_lines SET fournisseur_id = v_garde
       WHERE fournisseur_id = v_perdant;
      GET DIAGNOSTICS v_lignes = ROW_COUNT;
      RAISE NOTICE 'Fusion CINECOM : % ligne(s) de devis repointee(s).', v_lignes;

      -- matos_item_loueurs : unique (item_id, loueur_id, numero_reference).
      DELETE FROM public.matos_item_loueurs d
       WHERE d.loueur_id = v_perdant
         AND EXISTS (
               SELECT 1 FROM public.matos_item_loueurs g
                WHERE g.loueur_id = v_garde
                  AND g.item_id   = d.item_id
                  AND g.numero_reference IS NOT DISTINCT FROM d.numero_reference);
      GET DIAGNOSTICS v_lignes = ROW_COUNT;
      IF v_lignes > 0 THEN
        RAISE NOTICE 'Fusion CINECOM : % doublon(s) materiel ecarte(s).', v_lignes;
      END IF;
      UPDATE public.matos_item_loueurs SET loueur_id = v_garde
       WHERE loueur_id = v_perdant;
      GET DIAGNOSTICS v_lignes = ROW_COUNT;
      RAISE NOTICE 'Fusion CINECOM : % lien(s) item-loueur repointe(s).', v_lignes;

      -- matos_version_loueur_infos : unique (version_id, loueur_id).
      DELETE FROM public.matos_version_loueur_infos d
       WHERE d.loueur_id = v_perdant
         AND EXISTS (
               SELECT 1 FROM public.matos_version_loueur_infos g
                WHERE g.loueur_id = v_garde AND g.version_id = d.version_id);
      UPDATE public.matos_version_loueur_infos SET loueur_id = v_garde
       WHERE loueur_id = v_perdant;
      GET DIAGNOSTICS v_lignes = ROW_COUNT;
      RAISE NOTICE 'Fusion CINECOM : % info(s) logistique repointee(s).', v_lignes;

      DELETE FROM public.fournisseurs WHERE id = v_perdant;
      v_fusions := v_fusions + 1;
      RAISE NOTICE 'Fusion CINECOM : fournisseur % supprime au profit de %.', v_perdant, v_garde;
    END LOOP;
  END LOOP;

  IF v_fusions = 0 THEN
    RAISE NOTICE 'Fusion CINECOM : aucun doublon trouve, rien a faire.';
  ELSE
    RAISE NOTICE 'Fusion CINECOM : % fusion(s) effectuee(s).', v_fusions;
  END IF;

  -- Signaler les autres doublons de nom, sans y toucher.
  FOR r IN
    SELECT org_id, min(btrim(nom)) AS nom, count(*) AS n
      FROM public.fournisseurs
     GROUP BY org_id, lower(btrim(nom))
    HAVING count(*) > 1
  LOOP
    RAISE NOTICE 'Doublon restant, non traite : "%" (% lignes), organisation %.',
      r.nom, r.n, r.org_id;
  END LOOP;
END $$;
