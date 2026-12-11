-- Fusion des doublons VIF dans public.fournisseurs.
--
-- Meme cas que CINECOM (20261211210000) : deux lignes de meme nom dans la
-- meme organisation, signalees par cette migration-la en s'appliquant.
-- Aucune contrainte d'unicite ne couvre (org_id, nom), d'ou leur existence.
--
-- Cette fois la logique est parametree par une liste de noms normalises :
-- la prochaine fusion ne demandera qu'une ligne a changer dans v_noms.
--
-- Pieges, identiques et toujours valables :
--  * matos_item_loueurs et matos_version_loueur_infos referencent fournisseurs
--    en ON DELETE CASCADE. Supprimer sans repointer detruirait des lignes de
--    materiel sans aucun message.
--  * leurs contraintes uniques incluent loueur_id, donc un UPDATE direct peut
--    les violer. La ligne perdante est supprimee quand la gagnante couvre
--    deja le meme couple.
--  * devis_lines.fournisseur_id est en ON DELETE SET NULL : perte silencieuse.
--
-- Idempotente : relancee, elle ne trouve plus de doublon et ne fait rien.

DO $$
DECLARE
  v_noms     text[] := ARRAY['vif'];
  v_nom      text;
  v_org      uuid;
  v_garde    uuid;
  v_perdant  uuid;
  v_nb       int;
  v_lignes   int;
  v_fusions  int := 0;
  r          record;
BEGIN
  FOREACH v_nom IN ARRAY v_noms LOOP
    FOR v_org IN
      SELECT org_id
        FROM public.fournisseurs
       WHERE lower(btrim(nom)) = v_nom
       GROUP BY org_id
      HAVING count(*) > 1
    LOOP
      SELECT count(*) INTO v_nb
        FROM public.fournisseurs
       WHERE org_id = v_org AND lower(btrim(nom)) = v_nom;

      IF v_nb > 5 THEN
        RAISE EXCEPTION
          'Fusion % : % lignes dans l''organisation %, trop pour une fusion automatique.',
          v_nom, v_nb, v_org;
      END IF;

      SELECT f.id INTO v_garde
        FROM public.fournisseurs f
       WHERE f.org_id = v_org AND lower(btrim(f.nom)) = v_nom
       ORDER BY (
           (SELECT count(*) FROM public.devis_lines               WHERE fournisseur_id = f.id)
         + (SELECT count(*) FROM public.matos_item_loueurs         WHERE loueur_id     = f.id)
         + (SELECT count(*) FROM public.matos_version_loueur_infos WHERE loueur_id     = f.id)
       ) DESC, f.created_at ASC NULLS LAST, f.id ASC
       LIMIT 1;

      FOR v_perdant IN
        SELECT id FROM public.fournisseurs
         WHERE org_id = v_org AND lower(btrim(nom)) = v_nom AND id <> v_garde
         ORDER BY id
      LOOP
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

        UPDATE public.devis_lines SET fournisseur_id = v_garde
         WHERE fournisseur_id = v_perdant;
        GET DIAGNOSTICS v_lignes = ROW_COUNT;
        RAISE NOTICE 'Fusion % : % ligne(s) de devis repointee(s).', v_nom, v_lignes;

        DELETE FROM public.matos_item_loueurs d
         WHERE d.loueur_id = v_perdant
           AND EXISTS (
                 SELECT 1 FROM public.matos_item_loueurs g
                  WHERE g.loueur_id = v_garde
                    AND g.item_id   = d.item_id
                    AND g.numero_reference IS NOT DISTINCT FROM d.numero_reference);
        GET DIAGNOSTICS v_lignes = ROW_COUNT;
        IF v_lignes > 0 THEN
          RAISE NOTICE 'Fusion % : % doublon(s) materiel ecarte(s).', v_nom, v_lignes;
        END IF;
        UPDATE public.matos_item_loueurs SET loueur_id = v_garde
         WHERE loueur_id = v_perdant;
        GET DIAGNOSTICS v_lignes = ROW_COUNT;
        RAISE NOTICE 'Fusion % : % lien(s) item-loueur repointe(s).', v_nom, v_lignes;

        DELETE FROM public.matos_version_loueur_infos d
         WHERE d.loueur_id = v_perdant
           AND EXISTS (
                 SELECT 1 FROM public.matos_version_loueur_infos g
                  WHERE g.loueur_id = v_garde AND g.version_id = d.version_id);
        UPDATE public.matos_version_loueur_infos SET loueur_id = v_garde
         WHERE loueur_id = v_perdant;
        GET DIAGNOSTICS v_lignes = ROW_COUNT;
        RAISE NOTICE 'Fusion % : % info(s) logistique repointee(s).', v_nom, v_lignes;

        DELETE FROM public.fournisseurs WHERE id = v_perdant;
        v_fusions := v_fusions + 1;
        RAISE NOTICE 'Fusion % : fournisseur % supprime au profit de %.', v_nom, v_perdant, v_garde;
      END LOOP;
    END LOOP;
  END LOOP;

  IF v_fusions = 0 THEN
    RAISE NOTICE 'Fusion : aucun doublon trouve, rien a faire.';
  ELSE
    RAISE NOTICE 'Fusion : % fusion(s) effectuee(s).', v_fusions;
  END IF;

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
